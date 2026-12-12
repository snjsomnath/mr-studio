# Keep a table on GitHub or GitLab

*For a team that wants the studio computer to pick up new versions by itself. No coding and no terminal: an account, a private repository, an access token, and Home does the rest.*

## Do you need this?

Most people do not. **Share** at the top right of the editor emails the table as one `.mrstable` file, and the studio computer opens it with **Update it** (see *Share a table, undo and history*). That stays the simple way.

A repository is worth it when a table changes often, when more than one computer follows it (the studio PC, a second table, a colleague's laptop), or when the table is too big to email. One computer makes the table and presses **Publish**; the others press **Update**. MR Studio never mixes two versions.

Pick one place for the repository. At Chalmers that is usually **Chalmers GitLab** (git.chalmers.se, your Chalmers login). Anyone else can use **GitHub** (free).

## Once on every computer: install Git

1. **Windows:** download Git from [git-scm.com/download/win](https://git-scm.com/download/win), open it and press **Next** through every page. The suggested choices are fine, and Git LFS (for big files) comes with it.
2. **Mac:** open **Terminal** (in Applications, Utilities), type `git --version` and press Return. If a box asks to install the command line developer tools, press **Install** and wait. That is the only time you need Terminal.
3. Tables with large videos or rasters may keep them with **Git LFS**. On a Mac install it from [git-lfs.com](https://git-lfs.com). MR Studio tells you when a table needs it.

## On GitHub

1. Make an account at [github.com/signup](https://github.com/signup), or sign in.
2. Open the [MR Studio table template](https://github.com/snjsomnath/mr-studio-site-template) and press **Use this template**, then **Create a new repository**.
3. Give it a name (say `lindholmen-table`), choose **Private**, and press **Create repository**. Private means only people you invite can see it.
4. Make an access token, which lets MR Studio sign in as you to this repository and nothing else: your picture at the top right, **Settings**, **Developer settings** (at the bottom of the left list), **Personal access tokens**, **Fine-grained tokens**, **Generate new token**.
5. Fill it in:
   - **Token name**: what it is for, such as `MR Studio on my laptop`.
   - **Expiration**: up to a year. Write the date down; when it passes, make a new token and paste it with **Sign in…** on the table's card.
   - **Repository access**: **Only select repositories**, then pick your table's repository.
   - **Permissions**, **Repository permissions**, **Contents**: **Read and write** on the computer where you make the table. **Read-only** is enough on the studio computer.
6. Press **Generate token** and **copy it now**: GitHub shows it only once. It starts with `github_pat_`.
7. Copy the repository's address: on the repository's page press the green **Code** button, choose **HTTPS**, and copy the address (it ends in `.git`).

## On Chalmers GitLab

1. Sign in at [git.chalmers.se](https://git.chalmers.se) with your Chalmers account.
2. **New project**, **Import project**, **Repository by URL**. Paste `https://github.com/snjsomnath/mr-studio-site-template.git` as the address and give the project a name.
3. Set **Visibility Level** to **Private** before you press **Create project**. GitLab picks **Internal** by itself, which lets everyone with a Chalmers account see the table.
   The table's automatic check is off on GitLab, so pushes do not send "Pipeline failed" emails. Chalmers GitLab has no runners to run it. A group that has them can turn it on as the template's README says.
4. Make an access token: your picture at the top, **Edit profile** (or **Preferences**), **Access tokens**, **Add new token**.
5. Fill it in:
   - **Token name**: such as `MR Studio on my laptop`, and an **Expiration date** (at most a year).
   - **Scopes**: tick **read_repository** and **write_repository** on the computer where you make the table. Only **read_repository** on the studio computer.
   - If GitLab offers a **fine-grained** token instead, pick only your table's project and give it **Project: Read** and **Code: Download** and **Push** (only **Download** on the studio computer).
6. Press **Create token** and **copy it now**: GitLab shows it only once. It starts with `glpat-`.
7. Copy the project's address: on the project's page press **Code** and copy **Clone with HTTPS**.

## In MR Studio

1. On Home, under Your tables, press **Get a table from a git repository…**.
2. Paste the address into **Address** and the token into **Access token**, then press **Get the table**. The token is kept in this computer's keychain for that server (github.com or git.chalmers.se) and never goes into the table or its files. Other tables from the same server use it too.
3. The table appears in Your tables with **From git.chalmers.se/…** under its name.
4. **Already have a table?** Choose **Show in folder** on both tables (the ⋯ menu on their cards). Copy everything from your old table's folder into the new one, replacing what is there, but leave out `calibration.json` and the `.mrstudio` folder. The new table's card then says **Publish to the repository**.
5. After you change the table in the editor, its card says **Publish to the repository**. Write a few words on what changed and press **Publish**.
6. On the studio computer do steps 1 to 3 with a read-only token. When there is a new version, the card says **Update from the repository (1 new)**. Nothing updates while the table is on the screens, and its calibration stays as it was.
7. **Update by itself**: on the studio computer, choose **Update by itself on this computer** in the card's ⋯ menu. The card then shows an **Updates by itself** pill, and the table takes the repository's newest version when MR Studio starts and again each time you press **Present**. It never updates a table that was changed on this computer, and if the repository can't be reached the show starts with the version that is here. The choice belongs to this computer and is never published. Press the pill to turn it off.
8. **Publish** sends only saved work. With **AutoSave** off in the editor, Save or Discard your changes first.
9. **A name of its own on one computer**: choose **Rename…** in the card's ⋯ menu, for example "Chalmers (ECOM)" on the studio computer. The new name shows on that computer only (Home, the operator window, the Dock or taskbar list). The table keeps its name in the repository, there is nothing to publish, and an Update keeps the name. The card shows **Published as "…"** under it; **Use "…" again** in the same window goes back. The name in the editor's **Place** tab is the published one, everyone's: changing it there is a change to publish.

## Going back, and changes set aside

- **Both changed**: when the repository has a newer version and the table also changed on this computer, Update and Publish ask what to keep. **Keep mine as a separate table, and take the repository's here** copies your version to a new table first. **Take the repository's, and set mine aside** keeps your changes on this computer only.
- **Go back to the repository's version…** in the card's ⋯ menu, when only this computer changed: the same two choices.
- **Set-aside changes…** in the card's ⋯ menu lists what was set aside, and when. **Restore as a separate table** makes a new table from the table as it is now with those changes laid over it; the table itself is not touched. **Delete** forgets them.
- Trying something you may not keep? Turn **AutoSave** off in the editor first: **File, Discard unsaved changes…** then goes back to the version you started from.

![Get a table from a git repository, with the access token, and Sign in on a table's card](docs/screenshots/780-git-signin.png)

## When something goes wrong

- **"The repository is private and wants a sign-in"**: press **Sign in…** on the table's card and paste a token.
- **"The repository did not accept this computer's access token"**: the token has expired, or it was made for another repository. Make a new one and paste it with **Replace the access token…** on the card.
- **"This computer may read the repository but not publish to it"**: the token is read-only. Make one with **Read and write** (GitHub) or **write_repository** (GitLab), or ask the repository's owner to give you write access. Paste the new token with **Sign in to …** in the card's ⋯ menu.
- **"A file is too large for the repository"**: GitHub refuses files over 100 MB. Make the video smaller, keep it with Git LFS, or use **Share** for that table.
- **"Git is not installed on this computer"**: install it as above, then quit and reopen MR Studio.
- **Forget a token** (a shared computer, or someone left the team): the **Signed in to …** pill on the card, then **Forget the sign-in**. Delete it on the website too, under the same Access tokens page.
