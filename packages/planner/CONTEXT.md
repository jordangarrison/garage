# Planner

A **project** is an ordered set of **pieces**. A piece is a unit of work and
may have ordered **tasks**, a cost, a schedule, and a **soft gate**. The gate
explains what work depends on; it does not prohibit editing. A piece can
also be **emergent**: the details are only known when the work starts.

A task check does not change piece status. The next piece is the first
in-progress piece, then the first ready piece. Recorded progress estimates
are kept separate from completed-piece counts. A **quick capture** enters
the named project, the first project, or a new Inbox if there are no projects.

A **document** may be attached to a project or stand alone. Its ordered blocks
include text, todos, links, and references to pieces. Project copies own new
pieces and tasks but share original document links; document todos are separate
from piece tasks.

A **pocket** is a time window with a work suggestion. A **money snapshot**
compares one-time and spread spending in whole dollars. Changing leverage
changes the selected series, not the figures. Budgets and spending estimates
are not inferred from individual piece costs.

The demo seed ports the Cultivate spike. Its `Few` effort maps to `half-day`;
`Multi` remains distinct as `multi-session`. A source document title without
a matching document stays a title, not a broken ID. Seeding only runs when
there are no projects. The application owns the backing SQLite layer.
