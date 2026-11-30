import { formatWhen } from '@/lib/ops';

// Cancellation truthfulness: a stop request and a confirmed stop are different
// states. Only a runtime confirmation may be shown as confirmed.
export function CancelStatus({ status, cancelConfirmedAt }: { status: string; cancelConfirmedAt?: string | null }) {
  if (status !== 'cancelled') return null;
  return cancelConfirmedAt ? (
    <p>Stopped in Agent HQ. The runtime confirmed the stop {formatWhen(cancelConfirmedAt)}.</p>
  ) : (
    <p>Stop requested in Agent HQ. The runtime has not confirmed that it stopped.</p>
  );
}
