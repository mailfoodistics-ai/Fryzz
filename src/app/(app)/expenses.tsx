import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Chip, Field, Header, IconButton, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { addExpenseCategory, createExpense, expenseSummary, listExpenseCategories, listExpenses } from '@/data/expenses';
import { addDays, istDate, prettyDateShort } from '@/lib/dates';
import { formatPaise, formatPaiseShort, rupeesToPaise } from '@/lib/money';
import { useAuth } from '@/state/auth';
import { PERMISSIONS } from '@/lib/permissions';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export default function ExpensesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuth((state) => state.user);
  const can = useAuth((state) => state.can);
  const today = istDate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState('cash');
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState('');
  const [showCategoryField, setShowCategoryField] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const categories = useQuery({ queryKey: ['expenseCategories'], queryFn: listExpenseCategories });
  const expenses = useQuery({ queryKey: ['expenses'], queryFn: () => listExpenses({ limit: 100 }) });
  const month = useQuery({ queryKey: ['expenseSummary', 'month', today.slice(0, 7)], queryFn: () => expenseSummary(`${today.slice(0, 7)}-01`, today) });
  const todaySummary = useQuery({ queryKey: ['expenseSummary', 'today', today], queryFn: () => expenseSummary(today, today) });
  const weekSummary = useQuery({ queryKey: ['expenseSummary', 'week', today], queryFn: () => expenseSummary(addDays(today, -6), today) });

  const grouped = useMemo(() => {
    const map = new Map<string, typeof expenses extends never ? never : NonNullable<typeof expenses.data>[number][]>();
    for (const expense of expenses.data ?? []) {
      const list = map.get(expense.expense_date) ?? [];
      list.push(expense);
      map.set(expense.expense_date, list);
    }
    return Array.from(map.entries());
  }, [expenses.data]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['expenses'] });
    await queryClient.invalidateQueries({ queryKey: ['expenseSummary'] });
    await queryClient.invalidateQueries({ queryKey: ['summary'] });
  };

  const save = async () => {
    if (!user || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!title.trim()) throw new Error('Enter a title.');
      if (rupeesToPaise(amount) <= 0) throw new Error('Enter an amount.');
      await createExpense({
        title: title.trim(),
        amountPaise: rupeesToPaise(amount),
        expenseDate: date,
        categoryId,
        description: description.trim() || null,
        paymentMethod: method,
        receiptUri,
        actor: user,
      });
      setTitle('');
      setAmount('');
      setDescription('');
      setReceiptUri(null);
      setOpen(false);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save expense.');
    } finally {
      setBusy(false);
    }
  };

  const pickReceipt = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.4 });
    if (!result.canceled && result.assets[0]) setReceiptUri(result.assets[0].uri);
  };

  const openNewExpense = () => {
    setTitle('');
    setAmount('');
    setCategoryId(null);
    setDate(today);
    setDescription('');
    setMethod('cash');
    setReceiptUri(null);
    setNewCategory('');
    setShowCategoryField(false);
    setError(null);
    setOpen(true);
  };

  return (
    <Screen padded scroll>
      <Header title="Expenses" subtitle="Rent, power, transport and more" onBack={() => router.back()} right={can(PERMISSIONS.EXPENSES_CREATE) ? <IconButton icon="add" label="Add expense" tone="brand" onPress={openNewExpense} /> : null} />

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
        <Card style={{ flex: 1 }}>
          <Txt variant="meta" tone="muted">TODAY</Txt>
          <Txt variant="h2">{formatPaiseShort(todaySummary.data?.totalPaise ?? 0)}</Txt>
        </Card>
        <Card style={{ flex: 1 }}>
          <Txt variant="meta" tone="muted">7 DAYS</Txt>
          <Txt variant="h2">{formatPaiseShort(weekSummary.data?.totalPaise ?? 0)}</Txt>
        </Card>
        <Card style={{ flex: 1 }}>
          <Txt variant="meta" tone="muted">MONTH</Txt>
          <Txt variant="h2">{formatPaiseShort(month.data?.totalPaise ?? 0)}</Txt>
        </Card>
      </View>

      {(month.data?.byCategory.length ?? 0) > 0 ? (
        <>
          <SectionTitle title="This month by category" />
          <Card>
            {(month.data?.byCategory ?? []).map((row) => (
              <View key={row.name} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                <Txt variant="small">{row.name}</Txt>
                <Txt variant="smallStrong">{formatPaise(row.total)}</Txt>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle title="Recent expenses" action={<Txt variant="small" tone="muted">Latest 100</Txt>} />
      {!grouped.length ? (
        <Card style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
          <Ionicons name="wallet-outline" size={30} color={colors.textSecondary} />
          <Txt variant="bodyStrong" style={{ marginTop: spacing.sm }}>No expenses recorded</Txt>
          <Txt variant="small" tone="muted" align="center" style={{ marginTop: 2, marginBottom: spacing.md }}>Record rent, supplies, transport, and other operating costs.</Txt>
          {can(PERMISSIONS.EXPENSES_CREATE) ? <Button title="Add first expense" icon="add" full={false} onPress={openNewExpense} /> : null}
        </Card>
      ) : null}
      {grouped.map(([day, list]) => (
        <View key={day} style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
            <Txt variant="smallStrong" tone="muted">{prettyDateShort(day)}</Txt>
            <Txt variant="smallStrong" tone="muted">{formatPaise(list.reduce((sum, item) => sum + item.amount_paise, 0))}</Txt>
          </View>
          <Card padded={false}>
            <View style={{ paddingHorizontal: spacing.lg }}>
              {list.map((expense) => (
                <View key={expense.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <View style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="wallet-outline" size={16} color={colors.brandDark} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="smallStrong">{expense.title}</Txt>
                    <Txt variant="small" tone="muted">
                      {expense.category_name ?? 'Uncategorised'} · {expense.payment_method}
                      {expense.created_by_name ? ` · ${expense.created_by_name}` : ''}
                    </Txt>
                  </View>
                  <Txt variant="smallStrong">{formatPaise(expense.amount_paise)}</Txt>
                </View>
              ))}
            </View>
          </Card>
        </View>
      ))}

      <Sheet visible={open && can(PERMISSIONS.EXPENSES_CREATE)} onClose={() => setOpen(false)} title="New expense" footer={<Button title="Save expense" onPress={() => void save()} loading={busy} />}>
        <Field label="Title" value={title} onChangeText={setTitle} placeholder="Cart space rent" autoFocus />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" containerStyle={{ flex: 1 }} placeholder="0" />
          <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} containerStyle={{ flex: 1 }} placeholder={today} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
          <Txt variant="smallStrong">Category</Txt>
          <Pressable onPress={() => setShowCategoryField(!showCategoryField)} hitSlop={6} accessibilityRole="button">
            <Txt variant="smallStrong" tone="brand">+ New</Txt>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
          {(categories.data ?? []).map((category) => (
            <Chip key={category.id} label={category.name} active={categoryId === category.id} onPress={() => setCategoryId(category.id)} />
          ))}
        </View>
        {showCategoryField ? (
          <Field
            label="New category"
            value={newCategory}
            onChangeText={setNewCategory}
            placeholder="Gas cylinder"
            right={
              <Pressable
                hitSlop={6}
                accessibilityRole="button"
                onPress={() => {
                  if (!newCategory.trim()) return;
                  void addExpenseCategory(newCategory.trim()).then(async () => {
                    setNewCategory('');
                    setShowCategoryField(false);
                    await queryClient.invalidateQueries({ queryKey: ['expenseCategories'] });
                  });
                }}
              >
                <Txt variant="smallStrong" tone="brand">Add</Txt>
              </Pressable>
            }
          />
        ) : null}
        <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>Paid by</Txt>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
          {['cash', 'upi', 'card'].map((option) => (
            <Chip key={option} label={option.toUpperCase()} active={method === option} onPress={() => setMethod(option)} />
          ))}
        </View>
        <Field label="Description" value={description} onChangeText={setDescription} placeholder="Optional note" multiline />
        <Pressable onPress={pickReceipt} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md }} accessibilityRole="button">
          <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {receiptUri ? <Image source={{ uri: receiptUri }} style={{ width: 48, height: 48 }} /> : <Ionicons name="camera-outline" size={20} color={colors.textSecondary} />}
          </View>
          <Txt variant="small" tone="muted">Attach receipt photo (optional)</Txt>
        </Pressable>
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
        {user ? <Badge label={`Will be recorded by ${user.name}`} tone="neutral" /> : null}
      </Sheet>
    </Screen>
  );
}
