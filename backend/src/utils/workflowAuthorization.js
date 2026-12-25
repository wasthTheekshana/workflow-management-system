function canAct(stage, instance, userId) {
  if (instance.claimed_by) {
    return instance.claimed_by === userId;
  }
  if (stage.assignee_type === 'user') {
    return stage.assignee_user_id === userId;
  }
  return false;
}

// Where several people decide, a stage is not held by one of them.
function isParallel(stage) {
  return stage.consensus_type === 'all' || stage.consensus_type === 'any';
}

// Whether someone is an approver after the changes administrators made at
// this stage, given whether the workflow itself makes them one.
function keepsPlace(handovers = [], userId, isMember) {
  return handovers.reduce((has, { from, to }) => (to === userId ? true : from === userId ? false : has), isMember);
}

module.exports = { canAct, isParallel, keepsPlace };
