---
bump: minor
issues: 780
---
### Sign in to a private GitHub or GitLab repository from Home

**Get a table from a git repository…** now has an **Access token** box for a private repository. The token is kept in this computer's keychain for that server (github.com, git.chalmers.se) and handed to git only for it, so it never lands in the table, its address or a log, and nobody has to set up git's own sign-in or paste tokens into addresses. A git table's card shows **Sign in…** when the repository asks for one, and **Signed in** to replace an expired token or forget it. Sign-in failures now say what to do.

The new Help guide **Keep a table on GitHub or GitLab** goes from no account to a table the studio computer follows, for GitHub and Chalmers GitLab side by side: a private repository (GitLab picks Internal by itself), the exact token boxes to tick for the author's and the studio computer, installing Git, and what each error means. **Share** by email stays the simple way.

![Get a table from a git repository, with the access token, and Sign in on a table's card](docs/screenshots/780-git-signin.png)
