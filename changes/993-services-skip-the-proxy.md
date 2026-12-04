---
bump: patch
issues: 993, 988
audience: developers
---
### A table's own services work on computers with a web proxy

On a computer with a web proxy set, such as a managed PC with `HTTP_PROXY`, the host sent its requests to the table's services through the proxy. The services then never became ready. It now talks to services on the same computer directly. A service elsewhere still goes through the proxy. The site contract also says what makes a copied backend travel well with a table: it stays inside its folder, keeps its data in `.data/` and caches in dot folders, lists every import, and names the tag it was copied from.
