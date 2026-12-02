---
bump: none
issues: 939
---
### No more "Pipeline failed" emails for tables on GitLab

The table template's GitLab check is now off until a team turns it on. Chalmers GitLab has no CI runners, so the check waited forever and emailed "Pipeline failed" on every push. A group that has runners copies `ci/gitlab-check.yml` to `.gitlab-ci.yml`. The GitHub check is unchanged.
