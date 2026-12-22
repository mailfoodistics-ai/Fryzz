import { all, first, nowIso, run } from '@/db/client';
import { uuid } from '@/lib/ids';
import { enqueue } from '@/sync/queue';
import type { AuthUser } from './auth';
import { requireBusiness } from './settings';

export type Employee = {
  id: string;
  business_id: string;
  name: string;
  phone: string | null;
  designation: string | null;
  joined_on: string | null;
  monthly_salary_paise: number;
  daily_wage_paise: number;
  active: number;
  created_at: string;
  updated_at: string;
};

export type AttendanceRow = { id: string; employee_id: string; date: string; status: string; note: string | null };
export type SalaryRow = {
  id: string;
  employee_id: string;
  period: string;
  type: string;
  base_paise: number;
  advances_paise: number;
  deductions_paise: number;
  net_paise: number;
  paid_on: string | null;
  status: string;
  note: string | null;
  created_at: string;
};

export async function listEmployees(): Promise<Employee[]> {
  return all<Employee>('SELECT * FROM employees WHERE active = 1 ORDER BY name');
}

export async function saveEmployee(input: {
  id?: string;
  name: string;
  phone?: string | null;
  designation?: string | null;
  joinedOn?: string | null;
  monthlySalaryPaise: number;
  dailyWagePaise: number;
}): Promise<string> {
  const business = await requireBusiness();
  const now = nowIso();
  if (input.id) {
    await run('UPDATE employees SET name=?, phone=?, designation=?, joined_on=?, monthly_salary_paise=?, daily_wage_paise=?, updated_at=? WHERE id=?', [
      input.name,
      input.phone ?? null,
      input.designation ?? null,
      input.joinedOn ?? null,
      input.monthlySalaryPaise,
      input.dailyWagePaise,
      now,
      input.id,
    ]);
    return input.id;
  }
  const id = uuid();
  await run(
    'INSERT INTO employees (id, business_id, name, phone, designation, joined_on, monthly_salary_paise, daily_wage_paise, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,1,?,?)',
    [id, business.id, input.name, input.phone ?? null, input.designation ?? null, input.joinedOn ?? null, input.monthlySalaryPaise, input.dailyWagePaise, now, now],
  );
  return id;
}

export async function markAttendance(employeeId: string, date: string, status: string, note?: string): Promise<void> {
  const business = await requireBusiness();
  await run(
    `INSERT INTO attendance (id, business_id, employee_id, date, status, note, created_at) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(employee_id, date) DO UPDATE SET status=excluded.status, note=excluded.note`,
    [uuid(), business.id, employeeId, date, status, note ?? null, nowIso()],
  );
}

export async function attendanceForDate(date: string): Promise<AttendanceRow[]> {
  return all<AttendanceRow>('SELECT * FROM attendance WHERE date = ?', [date]);
}

export async function employeeAttendance(employeeId: string, from: string, to: string): Promise<AttendanceRow[]> {
  return all<AttendanceRow>('SELECT * FROM attendance WHERE employee_id = ? AND date BETWEEN ? AND ? ORDER BY date DESC', [employeeId, from, to]);
}

export async function salaryHistory(employeeId?: string): Promise<SalaryRow[]> {
  if (employeeId) {
    return all<SalaryRow>('SELECT * FROM salary_records WHERE employee_id = ? ORDER BY created_at DESC', [employeeId]);
  }
  return all<SalaryRow>('SELECT * FROM salary_records ORDER BY created_at DESC');
}

export async function recordSalary(input: {
  employeeId: string;
  period: string;
  type?: 'salary' | 'advance';
  basePaise?: number;
  advancesPaise?: number;
  deductionsPaise?: number;
  netPaise?: number;
  actor: AuthUser;
  note?: string | null;
}): Promise<string> {
  const business = await requireBusiness();
  const employee = await first<Employee>('SELECT * FROM employees WHERE id = ?', [input.employeeId]);
  if (!employee) throw new Error('Employee not found.');
  const base = input.basePaise ?? (input.type === 'advance' ? 0 : employee.monthly_salary_paise);
  const advances = input.advancesPaise ?? 0;
  const deductions = input.deductionsPaise ?? 0;
  const net = input.netPaise ?? base - advances - deductions;
  if (net <= 0) throw new Error('Net amount must be greater than zero.');
  const id = uuid();
  await run(
    `INSERT INTO salary_records (id, business_id, employee_id, period, type, base_paise, advances_paise, deductions_paise, net_paise, paid_on, status, note, created_by, created_at, sync_status)
     VALUES (?,?,?,?,?,?,?,?,?,?,'paid',?,?,?,'pending')`,
    [id, business.id, input.employeeId, input.period, input.type ?? 'salary', base, advances, deductions, net, nowIso().slice(0, 10), input.note ?? null, input.actor.id, nowIso()],
  );
  await enqueue('salary', id, 'upsert', { employee_id: input.employeeId, net_paise: net, period: input.period });
  return id;
}

export async function salarySummary(month: string): Promise<{ totalPaise: number; advancePaise: number }> {
  const rows = await all<{ type: string; total: number }>(
    `SELECT type, COALESCE(SUM(net_paise),0) AS total FROM salary_records WHERE period = ? GROUP BY type`,
    [month],
  );
  return {
    totalPaise: rows.find((row) => row.type === 'salary')?.total ?? 0,
    advancePaise: rows.find((row) => row.type === 'advance')?.total ?? 0,
  };
}
