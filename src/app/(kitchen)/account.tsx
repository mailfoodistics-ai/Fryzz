import { StaffMore } from '@/components/StaffMore';

export default function KitchenMoreScreen() {
  return (
    <StaffMore
      title="Kitchen"
      hint="Work queue and cloud sync"
      historyHref="/(kitchen)/history"
      updatesHref="/(kitchen)/updates"
      printerHref="/(kitchen)/printer"
    />
  );
}
