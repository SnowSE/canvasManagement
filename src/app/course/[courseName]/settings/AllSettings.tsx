"use client";

import AssignmentGroupManagement from "./AssignmentGroupManagement";
import { CanvasNavigationManagement } from "./canvasNavigation.tsx/CanvasNavigationManagement";
import DaysOfWeekSettings from "./DaysOfWeekSettings";
import DefaultDueTime from "./DefaultDueTime";
import DefaultFileUploadTypes from "./DefaultFileUploadTypes";
import Classroom50Settings from "./Classroom50Settings";
import HolidayConfig from "./HolidayConfig";
import StartAndEndDate from "./StartAndEndDate";
import SubmissionDefaults from "./SubmissionDefaults";
import StudentsSettings from "./StudentsSettings";
import GroupsSettings from "./GroupsSettings";
import NavigationKeysSetting from "./NavigationKeysSetting";

export default function AllSettings() {
  return (
    <>
      <DaysOfWeekSettings />
      <StartAndEndDate />
      <Classroom50Settings />
      <SubmissionDefaults />
      <DefaultFileUploadTypes />
      <DefaultDueTime />
      <AssignmentGroupManagement />
      <StudentsSettings />
      <GroupsSettings />
      <HolidayConfig />
      <CanvasNavigationManagement />
      <NavigationKeysSetting />
      <div className="p-16"></div>
      <div className="p-16"></div>
      <div className="p-16"></div>
      <div className="p-16"></div>
      <div className="p-16"></div>
    </>
  );
}
