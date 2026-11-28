import { Planned } from '@/components/hq/ui';

export default function ControlsPage() {
  return <Planned title="Internal controls" body="There is no policy engine. Stopping an assignment updates Agent HQ. It does not prove the runtime stopped, and an approval on this page would not be enforced." />;
}
