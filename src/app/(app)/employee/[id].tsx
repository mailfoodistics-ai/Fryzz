import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Chip, Field, Header, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { attendanceForDate, employeeAttendance, listEmployees, markAttendance, recordSalary, salaryHistory } from '@/data/employees';
import { addDays, istDate, prettyDateShort } from '@/lib/dates';
import { formatPaise, rupeesToPaise } from '@/lib/money';
import { PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

const STATUSES = [
  { label: 'Present', value: 'present' },
  { label: 'Half day', value: 'half_day' },
  { label: 'Absent', value: 'absent' },
  { label: 'Leave', value: 'leave' },
];

export default function EmployeeDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuth((state) => state.user);
  const can = useAuth((state) => state.can);
  const today = istDate();
  const [payOpen, setPayOpen] = useState(false);
  const [payType, setPayType] = useState<'salary' | 'advance'>('advance');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [attendanceNote, setAttendanceNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const employees = useQuery({ queryKey: ['employees'], queryFn: listEmployees });
  const employee = employees.data?.find((row) => row.id === id);
  const todayAttendance = useQuery({ queryKey: ['attendance', today], queryFn: () => attendanceForDate(today) });
  const history = useQuery({ queryKey: ['employeeAttendance', id], queryFn: () => employeeAttendance(id, addDays(today, -30), today), enabled: !!id });
  const salaries = useQuery({ queryKey: ['salaries', id], queryFn: () => salaryHistory(id), enabled: !!id && can(PERMISSIONS.SALARY_VIEW) });

  const currentAttendance = todayAttendance.data?.find((row) => row.employee_id === id);
  const currentStatus = currentAttendance?.status;

  useEffect(() => {
    setAttendanceNote(currentAttendance?.note ?? '');
  }, [currentAttendance?.note]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['attendance', today] });
    await queryClient.invalidateQueries({ queryKey: ['employeeAttendance', id] });
    await queryClient.invalidateQueries({ queryKey: ['salaries', id] });
    await queryClient.invalidateQueries({ queryKey: ['salarySummary'] });
    await queryClient.invalidateQueries({ queryKey: ['summary'] });
  };

  const submitSalary = async () => {
    if (!user || busy) return;
    setBusy(true);
    setError(null);
    try {
      const amountPaise = rupeesToPaise(amount);
      if (amountPaise <= 0) throw new Error('Enter an amount.');
      await recordSalary({
        employeeId: id,
        period: payType === 'advance' ? today : today.slice(0, 7),
        type: payType,
        basePaise: payType === 'salary' ? employee?.monthly_salary_paise ?? amountPaise : 0,
        advancesPaise: 0,
        deductionsPaise: 0,
        netPaise: amountPaise,
        actor: user,
        note: note || null,
      });
      setAmount('');
      setNote('');
      setPayOpen(false);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save payment.');
    } finally {
      setBusy(false);
    }
  };

  if (!employee) {
    return (
      <Screen padded>
        <Header title="Employee" onBack={() => router.back()} />
        <Txt variant="small" tone="muted" style={{ marginTop: spacing.xl }}>
          {employees.isLoading ? 'Loading…' : 'Employee not found.'}
        </Txt>
      </Screen>
    );
  }

  return (
    <Screen padded scroll>
      <Header
        title={employee.name}
        subtitle={`${employee.designation ?? 'Staff'} · ${employee.phone ?? 'No phone'}`}
        onBack={() => router.back()}
      />

      {can(PERMISSIONS.SALARY_VIEW) ? (
        <>
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
            <Card style={{ flex: 1 }}>
              <Txt variant="meta" tone="muted">MONTHLY SALARY</Txt>
              <Txt variant="h2">{formatPaise(employee.monthly_salary_paise)}</Txt>
            </Card>
            <Card style={{ flex: 1 }}>
              <Txt variant="meta" tone="muted">DAILY WAGE</Txt>
              <Txt variant="h2">{formatPaise(employee.daily_wage_paise)}</Txt>
            </Card>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
            <Button title="Pay salary" variant="outline" style={{ flex: 1 }} onPress={() => { setPayType('salary'); setAmount(String(employee.monthly_salary_paise / 100)); setPayOpen(true); }} />
            <Button title="Give advance" variant="outline" style={{ flex: 1 }} onPress={() => { setPayType('advance'); setAmount(''); setPayOpen(true); }} />
          </View>
        </>
      ) : null}

      <SectionTitle title={`Attendance today · ${prettyDateShort(today)}`} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {STATUSES.map((status) => (
          <Chip
            key={status.value}
            label={status.label}
            active={currentStatus === status.value}
            onPress={() => void markAttendance(employee.id, today, status.value, attendanceNote.trim() || undefined).then(refresh)}
          />
        ))}
      </View>
      <Field label="Attendance note (optional)" value={attendanceNote} onChangeText={setAttendanceNote} placeholder="Late arrival, approved leave…" containerStyle={{ marginTop: spacing.sm }} />
      <Txt variant="small" tone="muted">Tap an attendance status to save it with this note.</Txt>

      <SectionTitle title="Last 30 days" action={<Txt variant="small" tone="muted">{history.data?.filter((row) => row.status === 'present').length ?? 0} present</Txt>} />
      <Card>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {(history.data ?? []).slice(0, 30).map((row) => (
            <View
              key={row.id}
              style={{
                width: 34,
                alignItems: 'center',
                paddingVertical: 4,
                borderRadius: 8,
                backgroundColor: row.status === 'present' ? `${colors.success}22` : row.status === 'absent' ? `${colors.error}22` : colors.bgSecondary,
              }}
            >
              <Text style={{ fontFamily: font.medium, fontSize: 9, color: colors.textSecondary }}>{row.date.slice(8)}</Text>
              <Text style={{ fontFamily: font.bold, fontSize: 10, color: row.status === 'present' ? colors.success : row.status === 'absent' ? colors.error : colors.textSecondary }}>
                {row.status === 'present' ? 'P' : row.status === 'absent' ? 'A' : row.status === 'half_day' ? 'H' : 'L'}
              </Text>
            </View>
          ))}
          {!history.data?.length ? <Txt variant="small" tone="muted">No attendance recorded yet.</Txt> : null}
        </View>
      </Card>

      {can(PERMISSIONS.SALARY_VIEW) ? (
        <>
          <SectionTitle title="Salary history" />
          <Card>
            {(salaries.data ?? []).map((record) => (
              <View key={record.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <View>
                  <Txt variant="smallStrong">{record.type === 'advance' ? 'Advance' : 'Salary'} · {record.period}</Txt>
                  <Txt variant="small" tone="muted">
                    Paid {record.paid_on ?? prettyDateShort(record.created_at.slice(0, 10))}
                    {record.note ? ` · ${record.note}` : ''}
                  </Txt>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt variant="smallStrong">{formatPaise(record.net_paise)}</Txt>
                  <Badge label={record.status} tone="success" size="sm" />
                </View>
              </View>
            ))}
            {!salaries.data?.length ? <Txt variant="small" tone="muted">No salary payments recorded yet.</Txt> : null}
          </Card>
        </>
      ) : null}

      <Sheet visible={payOpen} onClose={() => setPayOpen(false)} title={payType === 'advance' ? 'Salary advance' : 'Pay salary'}>
        <Txt variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
          Salary payments are stored separately from operating expenses.
        </Txt>
        <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" />
        <Button title="Save payment" onPress={() => void submitSalary()} loading={busy} />
        {error ? <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{error}</Txt> : null}
      </Sheet>
    </Screen>
  );
}
