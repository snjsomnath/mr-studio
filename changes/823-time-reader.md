---
bump: minor
issues: 823
---
### Times in your data read the same on every computer

A time in a data file or a feed is now read the same way on the Mac and on Windows, and a time without its own zone, such as `2026-12-05 19:00` or `lör 5 dec kl 19.30`, is read as that time at the table (its time zone in Table settings, summer time included) instead of the time zone of the computer showing it. Layers that appear through time read ISO dates, iCal times, day-first dates such as 05/12/2026 and 5.12.2026, Swedish and English month and day names, 19.30, kl 19 and 7pm, and Unix times. Text that isn't a time is no longer guessed at. This is the first piece of events on the table (#819).
