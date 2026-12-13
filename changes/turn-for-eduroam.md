---
bump: minor
issues: 1187
---
### Phones on eduroam: a network check and TURN over port 443

A phone that can't reach the table now says what its network lets through, and `…/v1/?check` shows the same on any network without a table. Strict networks such as eduroam can block the usual relay port, so a new **Phone link through TURN** source in Settings, Sources and keys (a free Cloudflare TURN key) lets phones join over port 443 as well.

![The join page's network check](docs/screenshots/1187-network-check.jpg)
