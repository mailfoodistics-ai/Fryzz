import { StaffMore } from '@/components/StaffMore';

export default function WaiterMoreScreen() {
  return (
    <StaffMore
      title="Waiter"
      hint="Orders, tokens and cloud sync"
      historyHref="/(waiter)/history"
      updatesHref="/(waiter)/updates"
      printerHref="/(waiter)/printer"
    />
  );
}
