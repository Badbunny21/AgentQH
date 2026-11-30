import { ControlsPanel } from '@/components/hq/ControlsPanel';
import { ReceiptCard } from '@/components/hq/ReceiptCard';
import { PageHeader } from '@/components/hq/ui';
import {
  buildDuplicateInvoiceAssignmentText,
  correctDuplicateInvoiceFixture,
  evaluateDuplicateInvoice,
  incorrectDuplicateInvoiceFixture,
  SYNTHETIC_INVOICE_ROWS,
} from '@/lib/controls/duplicateInvoice';

function demoDocument(agentResult: unknown, control: ReturnType<typeof evaluateDuplicateInvoice>, fixture: boolean) {
  return {
    schemaVersion: 1,
    receiptId: fixture ? 'wr_fixture_incorrect' : 'wr_fixture_correct',
    text: 'Fixture receipt for AgentHQ Controls demonstration.',
    assignment: {
      id: fixture ? 'fixture-incorrect' : 'fixture-correct',
      text: buildDuplicateInvoiceAssignmentText(),
      status: 'done',
      requestedAt: '2026-11-29T19:50:00Z',
    },
    requester: { userId: 'demo-user', displayName: { available: false } },
    agent: { id: 'demo-agent', name: 'Ledger' },
    runtime: { available: true, id: 'hermes', emulator: false, mixed: false, ids: ['hermes'] },
    execution: { assignmentId: fixture ? 'fixture-incorrect' : 'fixture-correct', externalRunId: fixture ? 'fixture-incorrect' : 'fixture-correct' },
    timing: {
      requestedAt: '2026-11-29T19:50:00Z',
      startedAt: '2026-11-29T19:51:00Z',
      completedAt: '2026-11-29T19:59:00Z',
      recordedAt: '2026-11-29T20:00:00Z',
    },
    events: [],
    result: { available: true, text: JSON.stringify(agentResult, null, 2) },
    artifacts: { available: false, items: [] },
    usage: { availability: 'unavailable' },
    cost: { availability: 'unavailable' },
    provenance: {
      classification: 'runtime_reported',
      independentlyVerified: false,
      tamperEvident: false,
      note: 'Fixture document for the Controls demonstration. Not independently verified. Not tamper-proof.',
    },
    humanReview: { status: control.reviewRequired ? 'pending' : 'not_requested' },
    controls: {
      status: control.status,
      reviewRequired: control.reviewRequired,
      results: [control],
    },
  };
}

export default function ControlsPage() {
  const correct = correctDuplicateInvoiceFixture();
  const incorrect = incorrectDuplicateInvoiceFixture();
  const passed = evaluateDuplicateInvoice(correct, {
    evaluatedAt: '2026-11-29T20:00:00Z',
    sourceRows: SYNTHETIC_INVOICE_ROWS,
  });
  const failed = evaluateDuplicateInvoice(incorrect, {
    evaluatedAt: '2026-11-29T20:00:00Z',
    sourceRows: SYNTHETIC_INVOICE_ROWS,
    demonstrationFixture: true,
  });

  return (
    <>
      <PageHeader
        eyebrow="Controls"
        title="Duplicate-invoice control"
        description="AgentHQ independently calculates expected financial results from the source register. A completed assignment does not become a passed validation by itself."
      />

      <section className="panel">
        <h2>What this control checks</h2>
        <p>Matching invoice number, vendor, and amount define a duplicate. Totals use integer cents. The agent never receives the expected answer.</p>
        <p className="muted">The panels below are labeled fixtures for the competition demonstration. They are not live Hermes output.</p>
      </section>

      <section className="panel">
        <h2>Correct fixture</h2>
        <ControlsPanel executionStatus="Completed" control={passed} />
      </section>
      <section className="panel">
        <ReceiptCard document={demoDocument(correct, passed, false)} recordedAt="2026-11-29T20:00:00Z" currentUserId="demo-user" />
      </section>

      <section className="panel">
        <h2>Incorrect fixture</h2>
        <p className="muted">Execution still completed. Validation failed because AgentHQ recalculated the register itself.</p>
        <ControlsPanel executionStatus="Completed" control={failed} />
      </section>
      <section className="panel">
        <ReceiptCard document={demoDocument(incorrect, failed, true)} recordedAt="2026-11-29T20:00:00Z" currentUserId="demo-user" />
      </section>
    </>
  );
}
