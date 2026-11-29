function sumProviderSettlements(settlements) {
  const countedTasks = new Set();
  let totalEarnings = 0;
  for (const row of settlements) {
    if (countedTasks.has(row.taskId)) continue;
    const task = row.task;
    if (task?.status !== 'PAID' || task.escrowStatus !== 'RELEASED'
      || task.paymentStatus !== 'RELEASED' || task.payments.length || task.disputes.length) continue;
    const payout = Number(row.providerPayoutAmount ?? row.amount);
    if (!Number.isFinite(payout) || payout < 0) continue;
    countedTasks.add(row.taskId);
    totalEarnings += payout;
  }
  return { totalEarnings, settledTasks: countedTasks.size, settlementMode: 'SIMULATED_DEMO' };
}

module.exports = { sumProviderSettlements };
