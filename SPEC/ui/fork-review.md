# Fork for Windows review findings

The observations below come from Fork for Windows. RepoPerch implements these three workflows on live checkouts. Its limits and counting rules are documented separately from observed behavior.

## 4E · Compare to Local Changes

In All Commits, right-click a single earlier commit and choose **Compare to Local Changes**. Fork opens the existing Changes inspector with the selected commit first and Local Changes second. Commit, File Tree and Reverse Commits are disabled. The command works even with a clean working tree, showing the cumulative difference since that commit.

Neither current nor other local branches nor the remote-tracking branch offered this shortcut in the menus inspected. Use the branch tip's commit in the graph. In a controlled fixture Fork included a later committed addition, a staged addition and the final working text of a partially staged file. The untracked path appeared only in Local Changes. RepoPerch follows this behavior and leaves the index untouched.

## 4F · Image comparisons

Fork showed two PNGs at native size, with red old and green new labels above them and dimensions and byte counts below. The bottom switcher defaults to Side-by-Side. Swipe starts with a centered vertical divider and shows old on the left. Onion Skin starts fully on the new version and blends the two with a slider.

RepoPerch uses the same modes for supported [raster diffs](../diffs.md). For a single added or deleted image, show the available side and omit overlay controls. Use arrow keys on the sliders or drag the Swipe divider. Image previews also work from the Commit tab and comparisons with Local Changes.

## 4H · Repository Statistics

**Repository → Repository Statistics…** opens a separate scrollable window labeled with the repository path. Its date-range picker has separate start and end calendars. Fork displays five sections in order.

1. **Commits per month** shows a wide activity chart with a contributor legend.
2. **All contributors** lists names and commit counts.
3. **Top contributors** shows percentage shares in a doughnut chart next to the contributor list.
4. **Commits per weekday** groups activity by day of the week.
5. **Commits per day hour** groups activity from 0 through 23.

The inspected Fork repository had one contributor and a single month of activity. Fork's exact branch, merge and timezone rules remain unverified. RepoPerch opens the report from the active checkout in the header. It counts each commit reachable in All Commits once, including merges, and groups by UTC author date. The inclusive date controls stay visible above the scrolling report. Use All dates to reset. The monthly chart and contributor shares show the five most active identities and group the remainder. RepoPerch shows each share as a horizontal bar with its percentage. The full contributor list is paged.
