---
bump: none
issues: 748
audience: developers
---
### The Edge smoke check stops failing on a busy runner

`Engine smoke (msedge on windows-latest)` failed on most pull requests on 28–29 Nov, each time at a different step: a screenshot with Street life on, the final controller screenshot ("waiting for fonts"), or the Present tab click. The Windows runner draws all three pages with SwiftShader, so a page can go 20–30 s without a frame. Screenshots are now tried twice (20 s, then 40 s), and a missing one is reported as a warning: they are pictures for people, and a real hang still fails the run through the 5 s frame check. The two clicks in Screens and calibration wait up to 90 s.
