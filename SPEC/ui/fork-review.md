# Fork for Windows review findings

These observations describe the installed Fork app. The live Forkette service currently implements revision comparisons through 4D.

## 4E · Compare to Local Changes

In All Commits, right-click a single earlier commit and choose **Compare to Local Changes**. Fork opens the existing Changes inspector with the selected commit first and Local Changes second. Commit, File Tree and Reverse Commits are disabled. The command works even with a clean working tree, showing the cumulative difference since that commit.

The current local branch and remote-tracking branch menus inspected did not offer this command. Use the branch tip's commit in the graph. A dedicated shortcut for a different local branch remains unverified. Check inclusion of untracked files and partially staged edits against a controlled fixture before implementing live reads.

## 4H · Repository Statistics

**Repository → Repository Statistics…** opens a separate scrollable window labeled with the repository path. Its date-range picker has separate start and end calendars. Fork displays five sections in order.

1. **Commits per month** shows a wide activity chart with a contributor legend.
2. **All contributors** lists names and commit counts.
3. **Top contributors** shows percentage shares in a doughnut chart next to the contributor list.
4. **Commits per weekday** groups activity by day of the week.
5. **Commits per day hour** groups activity from 0 through 23.

The inspected repository had one contributor and a single month of activity. Verify branch scope, merge counting and timezone rules before matching totals.
