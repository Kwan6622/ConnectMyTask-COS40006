// How an admin's dispute decision turns into money and warnings.
//
// finding VALID: the complaint holds. The person who complained is compensated with a
//   share of the agreed price that depends on how serious the problem was, and the other
//   party (at fault) can get an account warning.
//     requester complained -> requester refunded compensation%, provider paid the rest
//     provider complained  -> provider paid compensation%, requester refunded the rest
// finding INVALID: the complaint was false. Nobody is compensated, the task resumes where
//   it stopped, and the person who complained can get a warning.

const SEVERITY_COMPENSATION = Object.freeze({
  MINOR: 25, // small defect, mostly done as agreed
  MODERATE: 50, // clear problem, about half of the value lost
  SERIOUS: 75, // most of the job not done or badly done
  CRITICAL: 100, // nothing usable delivered / no payment at all for finished work
});

// Warn the party at fault by default from MODERATE up; a MINOR finding is settled with money only.
const WARN_BY_DEFAULT = Object.freeze({ MINOR: false, MODERATE: true, SERIOUS: true, CRITICAL: true });

function badRequest(message) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

/**
 * @returns {{ finding, severity, compensationPercent, providerPercent, openerRole,
 *             warnUserId, warnRole, disputeStatus }}
 */
function planDisputeSettlement(task, dispute, decision) {
  const openerRole = dispute.openedById === task.createdById ? 'REQUESTER'
    : dispute.openedById === task.assignedProviderId ? 'PROVIDER' : null;
  if (!openerRole) throw badRequest('The dispute was not opened by the requester or the assigned provider');

  const finding = decision.finding;
  if (!['VALID', 'INVALID'].includes(finding)) throw badRequest('Choose whether the complaint is valid or false');
  const otherUserId = openerRole === 'REQUESTER' ? task.assignedProviderId : task.createdById;

  if (finding === 'INVALID') {
    const warn = decision.warnAtFault !== false;
    return {
      finding,
      severity: null,
      compensationPercent: 0,
      providerPercent: null, // no money moves; the task resumes
      openerRole,
      warnUserId: warn ? dispute.openedById : null,
      warnRole: warn ? openerRole : null,
      disputeStatus: 'REJECTED',
    };
  }

  const severity = decision.severity;
  if (!SEVERITY_COMPENSATION[severity]) throw badRequest('Choose how serious the problem is');
  const compensationPercent = decision.compensationPercent ?? SEVERITY_COMPENSATION[severity];
  if (!Number.isInteger(compensationPercent) || compensationPercent < 0 || compensationPercent > 100) {
    throw badRequest('Compensation must be a whole percentage from 0 to 100');
  }
  const warn = decision.warnAtFault ?? WARN_BY_DEFAULT[severity];
  return {
    finding,
    severity,
    compensationPercent,
    providerPercent: openerRole === 'REQUESTER' ? 100 - compensationPercent : compensationPercent,
    openerRole,
    warnUserId: warn ? otherUserId : null,
    warnRole: warn ? (openerRole === 'REQUESTER' ? 'PROVIDER' : 'REQUESTER') : null,
    disputeStatus: 'RESOLVED',
  };
}

function describePlan(plan) {
  if (plan.finding === 'INVALID') {
    return `Complaint found false; task resumes${plan.warnRole ? `; warning to ${plan.warnRole.toLowerCase()}` : ''}.`;
  }
  return `Complaint valid (${plan.severity}); ${plan.openerRole.toLowerCase()} compensated ${plan.compensationPercent}%: `
    + `provider ${plan.providerPercent}%, requester refund ${100 - plan.providerPercent}%`
    + `${plan.warnRole ? `; warning to ${plan.warnRole.toLowerCase()}` : ''}.`;
}

module.exports = { SEVERITY_COMPENSATION, WARN_BY_DEFAULT, planDisputeSettlement, describePlan };
