import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Card, Field, Header, IconButton, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { listSuppliers, saveSupplier, type Supplier } from '@/data/inventory';
import { PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function SuppliersScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const can = useAuth((state) => state.can);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: listSuppliers });

  const openForm = (supplier?: Supplier) => {
    setEditing(supplier ?? null);
    setName(supplier?.name ?? '');
    setPhone(supplier?.phone ?? '');
    setAddress(supplier?.address ?? '');
    setNotes(supplier?.notes ?? '');
    setError(null);
    setOpen(true);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!name.trim()) throw new Error('Enter a supplier name.');
      await saveSupplier({ id: editing?.id, name: name.trim(), phone: phone.trim() || null, address: address.trim() || null, notes: notes.trim() || null });
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save supplier.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Suppliers" subtitle="People you buy stock from" onBack={() => router.back()} right={can(PERMISSIONS.SUPPLIERS_MANAGE) ? <IconButton icon="add" label="Add supplier" tone="brand" onPress={() => openForm()} /> : null} />

      <SectionTitle title="All suppliers" />
      <View style={{ gap: spacing.sm }}>
        {(suppliers.data ?? []).map((supplier) => (
          <Card key={supplier.id} onPress={can(PERMISSIONS.SUPPLIERS_MANAGE) ? () => openForm(supplier) : undefined}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="business-outline" size={18} color={colors.brandDark} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{supplier.name}</Txt>
                <Txt variant="small" tone="muted">
                  {supplier.phone ?? 'No phone'} {supplier.address ? `· ${supplier.address}` : ''}
                </Txt>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
            </View>
          </Card>
        ))}
        {!suppliers.data?.length ? (
          <Card style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
            <Ionicons name="business-outline" size={30} color={colors.textSecondary} />
            <Txt variant="bodyStrong" style={{ marginTop: spacing.sm }}>No suppliers yet</Txt>
            <Txt variant="small" tone="muted" align="center" style={{ marginTop: 2, marginBottom: spacing.md }}>Save supplier contacts to link them to purchases and ingredients.</Txt>
            {can(PERMISSIONS.SUPPLIERS_MANAGE) ? <Button title="Add first supplier" icon="add" full={false} onPress={() => openForm()} /> : null}
          </Card>
        ) : null}
      </View>

      <Sheet visible={open && can(PERMISSIONS.SUPPLIERS_MANAGE)} onClose={() => setOpen(false)} title={editing ? 'Edit supplier' : 'New supplier'} footer={<Button title={editing ? 'Save changes' : 'Save supplier'} onPress={() => void save()} loading={busy} />}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Green Farm Produce" />
        <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="Optional" />
        <Field label="Address" value={address} onChangeText={setAddress} placeholder="Optional" />
        <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Delivery days, rates…" multiline />
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
      </Sheet>
    </Screen>
  );
}
