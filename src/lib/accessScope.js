/**
 * Active user access scope for client-side query filtering.
 * Ensures non-admin staff members only see leads, follow-ups, and call logs assigned to them.
 */
let currentScope = {
  email: null,
  isAdmin: false,
};

export function setAccessScope({ email = null, isAdmin = false } = {}) {
  currentScope = {
    email: email ? email.trim().toLowerCase() : null,
    isAdmin: Boolean(isAdmin),
  };
}

export function getAccessScope() {
  return currentScope;
}

export function isRecordAssignedToCurrentUser(assignedEmail) {
  if (!currentScope.email) return false;
  if (currentScope.isAdmin) return true;
  if (!assignedEmail) return false;
  return assignedEmail.trim().toLowerCase() === currentScope.email;
}
