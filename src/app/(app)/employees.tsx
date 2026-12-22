import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Field, Header, IconButton, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { listEmployees, saveEmployee, salarySummary, type Employee } from '@/data/employees';
import { istDate, prettyDateShort } from '@/lib/dates';
import { formatPaise, rupeesToPaise } from '@/lib/money';
import { PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function EmployeesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const can = useAuth((state) => state.can);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [designation, setDesignation] = useState('');
  const [salary, setSalary] = useState('');
  const [wage, setWage] = useState('');
  const [joinedOn, setJoinedOn] = useState(istDate());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const employees = useQuery({ queryKey: ['employees'], queryFn: listEmployees });
  const month = useQuery({ queryKey: ['salarySummary', istDate().slice(0, 7)], queryFn: () => salarySummary(istDate().slice(0, 7)) });

  const openForm = (employee?: Employee) => {
    setEditing(employee ?? null);
    setName(employee?.name ?? '');
    setPhone(employee?.phone ?? '');
    setDesignation(employee?.designation ?? '');
    setSalary(employee ? String(employee.monthly_salary_paise / 100) : '');
    setWage(employee ? String(employee.daily_wage_paise / 100) : '');
    setJoinedOn(employee?.joined_on ?? istDate());
    setError(null);
    setOpen(true);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!name.trim()) throw new Error('Enter a name.');
      await saveEmployee({
        id: editing?.id,
        name: name.trim(),
        phone: phone.trim() || null,
        designation: designation.trim() || null,
        joinedOn,
        monthlySalaryPaise: rupeesToPaise(salary),
        dailyWagePaise: rupeesToPaise(wage),
      });
      setName('');
      setPhone('');
      setDesignation('');
      setSalary('');
      setWage('');
      setEditing(null);
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['employees'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save employee.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Employees" subtitle="Attendance, advances and salary" onBack={() => router.back()} right={can(PERMISSIONS.EMPLOYEES_MANAGE) ? <IconButton icon="person-add-outline" label="Add employee" tone="brand" onPress={() => openForm()} /> : null} />

      {can(PERMISSIONS.SALARY_VIEW) ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
          <Card style={{ flex: 1 }}>
            <Txt variant="meta" tone="muted">SALARY THIS MONTH</Txt>
            <Txt variant="h2">{formatPaise(month.data?.totalPaise ?? 0)}</Txt>
          </Card>
          <Card style={{ flex: 1 }}>
            <Txt variant="meta" tone="muted">ADVANCES</Txt>
            <Txt variant="h2">{formatPaise(month.data?.advancePaise ?? 0)}</Txt>
          </Card>
        </View>
      ) : (
        <Card style={{ marginTop: spacing.lg }}>
          <Txt variant="small" tone="muted">Salary figures are hidden for your role.</Txt>
        </Card>
      )}

      <SectionTitle title="Team" action={<Txt variant="small" tone="muted">{employees.data?.length ?? 0} active</Txt>} />
      <View style={{ gap: spacing.sm }}>
        {(employees.data ?? []).map((employee) => (
          <View key={employee.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Card style={{ flex: 1 }} onPress={() => router.push(`/(app)/employee/${employee.id}`)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View style={{ width: 42, height: 42, borderRadius: 42, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 15, color: colors.text }}>{employee.name.slice(0, 1)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{employee.name}</Txt>
                  <Txt variant="small" tone="muted">
                    {employee.designation ?? 'Staff'} · joined {employee.joined_on ? prettyDateShort(employee.joined_on) : '—'}
                  </Txt>
                </View>
                {can(PERMISSIONS.SALARY_VIEW) ? <Badge label={formatPaise(employee.monthly_salary_paise)} tone="neutral" size="sm" /> : null}
                <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
              </View>
            </Card>
            {can(PERMISSIONS.EMPLOYEES_MANAGE) ? <IconButton icon="create-outline" label={`Edit ${employee.name}`} onPress={() => openForm(employee)} /> : null}
          </View>
        ))}
        {!employees.data?.length ? <Txt variant="small" tone="muted">No employees yet.</Txt> : null}
      </View>

      <Sheet visible={open && can(PERMISSIONS.EMPLOYEES_MANAGE)} onClose={() => setOpen(false)} title={editing ? 'Edit employee' : 'New employee'} footer={<Button title={editing ? 'Save changes' : 'Save employee'} onPress={() => void save()} loading={busy} />}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Ravi Kumar" />
        <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="Optional" />
        <Field label="Role" value={designation} onChangeText={setDesignation} placeholder="Cook, counter staff…" />
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Field label="Monthly salary (₹)" value={salary} onChangeText={setSalary} keyboardType="decimal-pad" containerStyle={{ flex: 1 }} />
          <Field label="Daily wage (₹)" value={wage} onChangeText={setWage} keyboardType="decimal-pad" containerStyle={{ flex: 1 }} />
        </View>
        <Field label="Joined on" value={joinedOn} onChangeText={setJoinedOn} placeholder="YYYY-MM-DD" />
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
      </Sheet>
    </Screen>
  );
}
