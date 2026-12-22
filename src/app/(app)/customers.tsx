import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, Field, Header, IconButton, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { customerOrders, listCustomers, saveCustomer, type Customer } from '@/data/customers';
import { prettyDateShort } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function CustomersScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedName, setSelectedName] = useState('');
  const [search, setSearch] = useState('');

  const customers = useQuery({ queryKey: ['customers', search], queryFn: () => listCustomers(search || undefined) });
  const orders = useQuery({ queryKey: ['customerOrders', selected], queryFn: () => customerOrders(selected!), enabled: !!selected });

  const openForm = (customer?: Customer) => {
    setEditing(customer ?? null);
    setName(customer?.name ?? '');
    setPhone(customer?.phone ?? '');
    setNotes(customer?.notes ?? '');
    setError(null);
    setOpen(true);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!name.trim()) throw new Error('Enter a name.');
      await saveCustomer({ id: editing?.id, name: name.trim(), phone: phone.trim() || null, notes: notes.trim() || null });
      setName('');
      setPhone('');
      setNotes('');
      setEditing(null);
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save customer.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Customers" subtitle="Optional. Billing never needs a phone number." onBack={() => router.back()} right={<IconButton icon="person-add-outline" label="Add customer" tone="brand" onPress={() => openForm()} />} />

      <Field containerStyle={{ marginTop: spacing.lg }} value={search} onChangeText={setSearch} placeholder="Search name or phone" />
      <SectionTitle title="Customer list" action={<Txt variant="small" tone="muted">{customers.data?.length ?? 0} people</Txt>} />
      <View style={{ gap: spacing.sm }}>
        {(customers.data ?? []).map((customer) => (
          <Card key={customer.id} onPress={() => { setSelected(customer.id); setSelectedName(customer.name); }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: font.bold, fontSize: 15, color: colors.text }}>{customer.name.slice(0, 1)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{customer.name}</Txt>
                <Txt variant="small" tone="muted">
                  {customer.phone ?? 'No phone'} · {customer.orders} orders
                </Txt>
              </View>
              <Txt variant="smallStrong">{formatPaise(customer.spent_paise)}</Txt>
            </View>
          </Card>
        ))}
        {!customers.data?.length ? <Txt variant="small" tone="muted">No customers saved yet.</Txt> : null}
      </View>

      <Sheet visible={open} onClose={() => setOpen(false)} title={editing ? 'Edit customer' : 'New customer'} footer={<Button title={editing ? 'Save changes' : 'Save customer'} onPress={() => void save()} loading={busy} />}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Customer name" />
        <Field label="Phone (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="Optional" />
        <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Regular, no onion…" />
        <Txt variant="small" tone="muted">Customer details are never shown on public order pages.</Txt>
        {error ? <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{error}</Txt> : null}
      </Sheet>

      <Sheet visible={!!selected} onClose={() => setSelected(null)} title={selectedName}>
        <Button
          title="Edit customer details"
          icon="create-outline"
          variant="outline"
          size="sm"
          style={{ marginBottom: spacing.md }}
          onPress={() => {
            const customer = customers.data?.find((item) => item.id === selected);
            setSelected(null);
            if (customer) openForm(customer);
          }}
        />
        {(orders.data ?? []).map((order) => (
          <View key={order.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View>
              <Txt variant="smallStrong">Token {formatToken(order.token_no)}</Txt>
              <Txt variant="small" tone="muted">{prettyDateShort(order.business_date)} · {order.status}</Txt>
            </View>
            <Txt variant="smallStrong">{formatPaise(order.total_paise)}</Txt>
          </View>
        ))}
        {!orders.data?.length ? <Txt variant="small" tone="muted">No orders linked yet.</Txt> : null}
      </Sheet>
    </Screen>
  );
}
