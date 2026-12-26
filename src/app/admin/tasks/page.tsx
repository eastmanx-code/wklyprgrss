import { redirect } from "next/navigation";

/**
 * The old one-photo CH Tasks page. CH Tasks now lives at /tasks, with
 * assignees, due dates, comments and tracking; this address forwards there so
 * an old bookmark still lands.
 */
export default function AdminTasksPage() {
  redirect("/tasks");
}
