//! A program the host starts, together with every program it starts in turn (#999).
//!
//! A service is rarely one process. On Windows a venv's `python.exe` is a launcher that starts
//! the real Python as its child, and a model may start workers of its own. Stopping only the
//! first process leaves the rest running: on the studio PC that kept a console window open,
//! kept the table's folder in use, and outlived the table.
//!
//! So each program starts in a tree of its own: on Windows a job object that ends everything in
//! it when the host lets go of it (also when the host itself ends), with no console window; on
//! macOS and Linux a process group of its own. Stopping the tree stops all of it.

use std::io;

/// Windows: start without a console window.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// A started program and everything it starts.
pub struct Tree {
    child: tokio::process::Child,
    #[cfg(windows)]
    job: Option<job::Job>,
}

impl Tree {
    /// Starts `command` in a tree of its own, with no console window on Windows.
    pub fn spawn(mut command: tokio::process::Command) -> io::Result<Self> {
        #[cfg(windows)]
        command.creation_flags(CREATE_NO_WINDOW);
        #[cfg(unix)]
        command.process_group(0);
        let child = command.spawn()?;
        #[cfg(windows)]
        let job = job::Job::holding(&child);
        Ok(Tree {
            child,
            #[cfg(windows)]
            job,
        })
    }

    /// The first program, for its output and its end.
    pub fn child(&mut self) -> &mut tokio::process::Child {
        &mut self.child
    }

    /// Stops the whole tree and waits for the first program to end.
    pub async fn kill(&mut self) {
        self.end_the_rest();
        let _ = self.child.kill().await;
    }

    fn end_the_rest(&self) {
        #[cfg(unix)]
        if let Some(pid) = self.child.id() {
            // The group has the first program's id. Ending a group that has already ended is harmless.
            unsafe {
                libc::killpg(pid as libc::pid_t, libc::SIGKILL);
            }
        }
        #[cfg(windows)]
        {
            // A program started in the moment before the tree was made is not in the job: end the
            // first program's descendants through their parent too.
            if let Some(pid) = self.child.id() {
                let mut taskkill = std::process::Command::new("taskkill");
                taskkill
                    .args(["/T", "/F", "/PID", &pid.to_string()])
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null());
                use std::os::windows::process::CommandExt;
                taskkill.creation_flags(CREATE_NO_WINDOW);
                let _ = taskkill.status();
            }
            if let Some(job) = &self.job {
                job.terminate();
            }
        }
    }
}

impl Drop for Tree {
    fn drop(&mut self) {
        // Still running when let go of (the host stopping mid-start, say): the whole tree goes.
        if matches!(self.child.try_wait(), Ok(None)) {
            self.end_the_rest();
            let _ = self.child.start_kill();
        }
        // On Windows, dropping the job also ends anything left in it.
    }
}

#[cfg(windows)]
mod job {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, TerminateJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    /// A job object that ends every process in it when it is closed.
    pub struct Job(HANDLE);

    // A job handle may be used and closed from any thread.
    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    impl Job {
        /// A job holding `child`, and so everything `child` starts from now on. None when
        /// Windows refuses (the host then still stops the program, with taskkill).
        pub fn holding(child: &tokio::process::Child) -> Option<Self> {
            let process = child.raw_handle()? as HANDLE;
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if job.is_null() {
                    return None;
                }
                let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let set = SetInformationJobObject(
                    job,
                    JobObjectExtendedLimitInformation,
                    &limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION as *const core::ffi::c_void,
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                if set == 0 || AssignProcessToJobObject(job, process) == 0 {
                    tracing::warn!("a service could not be put in a job object; it is stopped with taskkill instead");
                    CloseHandle(job);
                    return None;
                }
                Some(Job(job))
            }
        }

        pub fn terminate(&self) {
            unsafe {
                TerminateJobObject(self.0, 1);
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}
