// Presentation-safe errors for the shared operations gateway. Never show
// untrusted database messages, constraint detail, SQL text or account IDs.
export type OperationsRecovery = "refresh" | "reauthenticate" | "correct-input" | "check-status";
export type OperationsFailure = { message: string; recovery: OperationsRecovery };

export function describeOperationsError(error: unknown): OperationsFailure {
  const value = typeof error === "object" && error !== null ? error as {code?: unknown; message?: unknown} : {};
  const code = typeof value.code === "string" ? value.code : "";
  const message = typeof value.message === "string" ? value.message : "";
  const refresh = (text: string): OperationsFailure => ({message:text,recovery:"refresh"});
  const correct = (text: string): OperationsFailure => ({message:text,recovery:"correct-input"});
  if (code === "42501" || code === "PGRST301" || code === "PGRST303") return {message:"Access denied. Check your account permissions and authenticator, then sign in again if needed.",recovery:"reauthenticate"};
  if (code === "PGRST202" || code === "PGRST204" || code === "42883") return {message:"The room operations service is not up to date. Contact campus support; no success has been confirmed.",recovery:"check-status"};
  if (code === "23P01" && message === "INSTRUCTOR_SCHEDULE_CONFLICT") return refresh("The instructor already has a scheduled class during one of these intervals. No class occurrences were published.");
  if (code === "23P01") return refresh("This time conflicts with an approved reservation. Refresh and choose another time.");
  if (code === "PT409" || code === "40001" || code === "40P01" || code === "55P03") return refresh("Room or reservation information changed. Refresh before trying again.");
  if (code === "23505" && message === "INVENTORY_CODE_CONFLICT") return correct("That inventory code already exists in the same building or campus.");
  if (code === "23505") return message === "REQUEST_KEY_CONFLICT"
    ? correct("This request was already submitted with different details. Refresh and start a new request if needed.")
    : refresh("A matching record already exists. Refresh before continuing.");
  if (code === "23503") return refresh("The selected room or reservation is no longer available.");
  if (code === "23514") {
    switch(message) {
      case "ROOM_HAS_RESERVATIONS": return refresh("This room has pending or approved reservations. Resolve them through the reservation workflow before changing the inventory.");
      case "ROOM_PHYSICALLY_OCCUPIED": return refresh("Security must recheck the room before its inventory can be changed.");
      case "INVENTORY_UNAVAILABLE": return refresh("The inventory record is no longer available.");
      case "INVALID_REPORT_RANGE": return correct("Choose up to 90 inclusive days within the past year, ending no later than today.");
      case "REPORT_BUILDING_UNAVAILABLE": return refresh("The report building is no longer available. Refresh and select a registered building.");
      case "INVALID_NOTIFICATION_SELECTION": return correct("Select up to 100 notifications to mark as read.");
      case "NOTIFICATION_UNAVAILABLE": return refresh("This notification is no longer available. Refresh your inbox.");
      case "INVALID_ANNOUNCEMENT": return correct("Check the audience, title, message and publication period of 1 to 30 days.");
      case "INVALID_RELOCATION": return correct("Review the replacement room and required verification before submitting.");
      case "RELOCATION_DESTINATION_UNSUITABLE": return refresh("Choose an active room on the same campus with sufficient known capacity.");
      case "RELOCATION_SOURCE_NOT_RESTRICTED": return refresh("The original room is no longer safety restricted. Review or withdraw this proposal.");
      case "RELOCATION_NOT_ELIGIBLE": return refresh("The booking or relocation proposal has changed or ended. Refresh before continuing.");
      case "RELOCATION_ALREADY_PENDING": return refresh("This booking already has a pending relocation. Review or withdraw it first.");
      case "RELOCATION_ACTIVE_VERIFICATION_REQUIRED": return refresh("For an active session, Security must confirm the affected group has left the original room and verify destination vacancy within the last 15 minutes.");
      case "INVALID_ACADEMIC_SCHEDULE": return correct("Check the course, section and future class interval. Publish 1 to 16 weekly occurrences within the next year, each at most 24 hours.");
      case "INSTRUCTOR_UNAVAILABLE": return refresh("The selected instructor no longer has an active instructor account.");
      case "ACADEMIC_SESSION_NOT_ELIGIBLE": return refresh("This class session cannot be confirmed now. Review its latest schedule and release status.");
      case "INVALID_MAP_POSITION": return correct("Choose a valid position on the aerial reference and confirm verification.");
      case "MAP_CAMPUS_MISMATCH": return refresh("This building is not registered in the active reference campus. Review its verified inventory record.");
      case "INVALID_INVENTORY": return correct("Review the inventory code, name, floor and capacity.");
      case "ROOM_RESTRICTED": return refresh("This room has a safety restriction. Choose another room or wait for clearance.");
      case "ROOM_UNAVAILABLE": case "TASK_UNAVAILABLE": return refresh("The selected room or task is no longer available.");
      case "ACTIVE_RELEASE_REQUIRED": return refresh("An active reservation cannot be cancelled. Request early release and wait for Security to confirm vacancy.");
      case "RELEASE_NOT_ELIGIBLE": case "RESERVATION_ALREADY_STARTED": case "INVALID_RESERVATION_TRANSITION": case "NOT_RESTRICTED": return refresh("This action is no longer available. Refresh the reservation and room status.");
      case "INVALID_FLAG_REASON": return correct("Choose a valid safety restriction reason.");
      case "INVALID_ROOM_ACTION": case "INVALID_RESERVATION_ACTION": case "IMMUTABLE_REQUEST": return correct("That action is not valid. Review your selection.");
      default: return correct("Review the reservation details and choose a valid future time.");
    }
  }
  if (code === "22007" || code === "22008" || code === "22P02" || code === "23502" || code === "22001") return correct("Review the required fields and date or time format.");
  // A timeout/disconnection may happen after a commit. Do not blindly retry
  // writes. Refresh the snapshot; only submit_room_request may be retried
  // with the exact same payload and request key after checking the result.
  return {message:"The operation could not be confirmed. Refresh to check its status before retrying.",recovery:"check-status"};
}
