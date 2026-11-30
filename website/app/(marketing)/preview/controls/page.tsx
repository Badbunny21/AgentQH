import type { Metadata } from 'next';
import Link from 'next/link';
import { ControlsPanel } from '@/components/hq/ControlsPanel';
import { ReceiptCard } from '@/components/hq/ReceiptCard';
import {
  buildDuplicateInvoiceAssignmentText,
  correctDuplicateInvoiceFixture,
  evaluateDuplicateInvoice,
  incorrectDuplicateInvoiceFixture,
  SYNTHETIC_INVOICE_ROWS,
} from '@/lib/controls/duplicateInvoice';

export const metadata: Metadata = {
  title: 'Controls preview — AgentHQ',
  robots: { index: false, follow: false },
};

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
    execution: {
      assignmentId: fixture ? 'fixture-incorrect' : 'fixture-correct',
      externalRunId: fixture ? 'fixture-incorrect' : 'fixture-correct',
    },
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

export default function ControlsPreviewPage() {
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
    <article className="preview-controls">
      <p className="eyebrow">Demonstration fixtures · not live agent activity</p>
      <h1>AgentHQ Controls</h1>
      <p>
        These panels show the duplicate-invoice control calculating expected totals from the source register
        and comparing them with an agent-shaped result. A completed execution can still fail validation.
      </p>
      <p><Link href="/preview">Back to product preview</Link></p>

      <section>
        <h2>Correct fixture</h2>
        <ControlsPanel executionStatus="Completed" control={passed} />
        <div className="preview-receipt">
          <ReceiptCard document={demoDocument(correct, passed, false)} recordedAt="2026-11-29T20:00:00Z" currentUserId="demo-user" />
        </div>
      </section>

      <section>
        <h2>Incorrect fixture</h2>
        <p>Execution completed. Validation failed. This is a labeled synthetic wrong answer, not a fabricated live failure.</p>
        <ControlsPanel executionStatus="Completed" control={failed} />
        <div className="preview-receipt">
          <ReceiptCard document={demoDocument(incorrect, failed, true)} recordedAt="2026-11-29T20:00:00Z" currentUserId="demo-user" />
        </div>
      </section>
    </article>
  );
}
