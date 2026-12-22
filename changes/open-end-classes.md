---
bump: patch
issues: 1208
---
### Legends with your own class edges read "< 45" and "≥ 70"

With **Classes › My own**, the first and last rows of a legend showed the data's own lowest and highest values, such as `32.5 – 45 dB` and `70 – 72.5 dB` on a noise map, which read as limits nobody chose. They are now open-ended: `< 45 dB` … `≥ 70 dB`. Equal, quantile and natural classes still show the data's range, since their ends come from it.
