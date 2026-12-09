import { pageTitle, titleHead } from "@/services/titleUtils";
import { createFileRoute } from "@tanstack/react-router";
import SemesterOverview from "@/app/course/[courseName]/semester/SemesterOverview";

export const Route = createFileRoute("/course/$courseName/semester")({
  head: ({ params }) =>
    titleHead(pageTitle({ thing: "Semester", courseName: params.courseName })),
  component: SemesterOverview,
});
