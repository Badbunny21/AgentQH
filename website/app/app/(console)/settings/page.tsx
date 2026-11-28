import { ProfileForm } from '@/components/hq/Forms';
import { PageHeader } from '@/components/hq/ui';
import { currentUserId, loadShell } from '@/lib/queries';

export default async function SettingsPage() {
  await currentUserId();
  const shell = await loadShell();
  if (!shell.user) return null;
  return (
    <>
      <PageHeader eyebrow="Settings" title="Account" description="This is a personal account. Roles, team members, and organization administration are not available." />
      <section className="panel">
        <p>Email: {shell.user.email}</p>
        <ProfileForm name={shell.user.name} />
      </section>
      <section className="panel">
        <h2>Not available here</h2>
        <p className="muted">Subscriptions are not for sale. Account deletion stays in the mobile app. There is no team invite.</p>
      </section>
    </>
  );
}
