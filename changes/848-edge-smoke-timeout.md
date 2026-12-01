---
bump: none
issues: 848
---
### CI: a hung smoke test fails in minutes and says where

Every step of the engine smoke test now has a time limit of 2 minutes: asking a page for its frame times, asking the host to turn a layer on or off, and closing the browser. A page or host that stops answering fails the run with the page and the step named, followed by the host's last log lines, instead of waiting until GitHub stops the job after 6 hours. A closed host connection fails what was waiting on it. The Edge job also stops after 20 minutes instead of 45 as a backstop; a normal run takes about 10 minutes.
