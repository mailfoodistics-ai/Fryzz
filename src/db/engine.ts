/**
 * A small SQL store that keeps every row in memory.
 *
 * The app has no database file any more. The cloud (Supabase) is the only
 * place where data lives between launches of the app. This store holds the
 * working copy while the app runs: the sync layer fills it from the cloud and
 * sends each change back, and Realtime patches it when another phone changes
 * a row.
 *
 * It understands the part of SQL that the app uses: SELECT with joins, groups,
 * sub-queries and aggregates; INSERT, UPDATE and DELETE; and the table
 * definitions in db/migrations.ts.
 */

export type SqlValue = string | number | null;
export type Row = Record<string, SqlValue>;

export class SqlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SqlError';
  }
}

type ColumnDef = {
  name: string;
  type: string;
  notNull: boolean;
  dflt: SqlValue | undefined;
};

type TableDef = {
  name: string;
  columns: ColumnDef[];
  pk: string[];
  rows: Map<string, Row>;
};

type IndexDef = {
  name: string;
  table: string;
  columns: string[];
  unique: boolean;
};

type Token = { k: 'ident' | 'num' | 'str' | 'param' | 'punct' | 'eof'; v: string };

const PUNCT2 = new Set(['<>', '!=', '<=', '>=', '||']);

function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const ch = sql[i];
    const next = i + 1 < n ? sql[i + 1] : '';
    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t') {
      i += 1;
      continue;
    }
    if (ch === '-' && next === '-') {
      while (i < n && sql[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_$]/.test(sql[j])) j += 1;
      tokens.push({ k: 'ident', v: sql.slice(i, j) });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(next))) {
      let j = i;
      while (j < n && /[0-9.]/.test(sql[j])) j += 1;
      tokens.push({ k: 'num', v: sql.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      let out = '';
      while (j < n) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            out += "'";
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        out += sql[j];
        j += 1;
      }
      tokens.push({ k: 'str', v: out });
      i = j;
      continue;
    }
    if (ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch;
      let j = i + 1;
      let out = '';
      while (j < n) {
        if (sql[j] === close) {
          if (close !== ']' && sql[j + 1] === close) {
            out += close;
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        out += sql[j];
        j += 1;
      }
      tokens.push({ k: 'ident', v: out });
      i = j;
      continue;
    }
    if (ch === '?') {
      tokens.push({ k: 'param', v: '?' });
      i += 1;
      continue;
    }
    const two = sql.slice(i, i + 2);
    if (PUNCT2.has(two)) {
      tokens.push({ k: 'punct', v: two });
      i += 2;
      continue;
    }
    tokens.push({ k: 'punct', v: ch });
    i += 1;
  }
  tokens.push({ k: 'eof', v: '' });
  return tokens;
}

// ------------------------------------------------------------------ syntax

type Expr =
  | { t: 'lit'; v: SqlValue }
  | { t: 'param'; i: number }
  | { t: 'col'; table: string | null; name: string }
  | { t: 'star' }
  | { t: 'func'; name: string; args: Expr[]; distinct: boolean }
  | { t: 'case'; operand: Expr | null; whens: { when: Expr; then: Expr }[]; other: Expr | null }
  | { t: 'bin'; op: string; l: Expr; r: Expr }
  | { t: 'un'; op: string; e: Expr }
  | { t: 'in'; e: Expr; list: Expr[] | null; sub: SelectAst | null; not: boolean }
  | { t: 'between'; e: Expr; lo: Expr; hi: Expr; not: boolean }
  | { t: 'isnull'; e: Expr; not: boolean }
  | { t: 'like'; e: Expr; pat: Expr; not: boolean }
  | { t: 'exists'; sub: SelectAst }
  | { t: 'sub'; sub: SelectAst }
  | { t: 'cast'; e: Expr; type: string };

type SelectAst = {
  t: 'select';
  distinct: boolean;
  columns: { expr: Expr; alias: string | null }[];
  from: { table: string; alias: string } | null;
  joins: { left: boolean; table: string; alias: string; on: Expr | null }[];
  where: Expr | null;
  groupBy: Expr[];
  having: Expr | null;
  orderBy: { expr: Expr; desc: boolean }[];
  limit: Expr | null;
  offset: Expr | null;
};

type Statement =
  | { t: 'select'; select: SelectAst }
  | {
      t: 'insert';
      table: string;
      or: 'none' | 'ignore' | 'replace';
      columns: string[];
      values: Expr[][];
      conflict: { columns: string[] | null; action: 'nothing' | 'update'; sets: { column: string; expr: Expr }[] } | null;
    }
  | { t: 'update'; table: string; sets: { column: string; expr: Expr }[]; where: Expr | null }
  | { t: 'delete'; table: string; where: Expr | null }
  | { t: 'createTable'; name: string; ifNotExists: boolean; columns: ColumnDef[]; pk: string[] }
  | { t: 'addColumn'; table: string; column: ColumnDef }
  | { t: 'createIndex'; name: string; table: string; columns: string[]; unique: boolean; ifNotExists: boolean }
  | { t: 'dropTable'; name: string }
  | { t: 'pragma'; name: string; value: Expr | null; arg: string | null };

const CLAUSE_WORDS = new Set([
  'from',
  'where',
  'group',
  'order',
  'limit',
  'offset',
  'having',
  'join',
  'left',
  'right',
  'inner',
  'outer',
  'on',
  'and',
  'or',
  'as',
  'union',
  'when',
  'then',
  'else',
  'end',
  'asc',
  'desc',
  'nulls',
]);

class Parser {
  private tokens: Token[];
  private pos = 0;
  private paramIndex = 0;

  constructor(sql: string) {
    this.tokens = tokenize(sql);
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private next(): Token {
    const token = this.tokens[this.pos];
    this.pos += 1;
    return token;
  }

  private isWord(value: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token.k === 'ident' && token.v.toLowerCase() === value;
  }

  private eatWord(value: string): boolean {
    if (this.isWord(value)) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  private expectWord(value: string): void {
    if (!this.eatWord(value)) throw new SqlError(`Expected ${value.toUpperCase()} but found "${this.peek().v}".`);
  }

  private isPunct(value: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token.k === 'punct' && token.v === value;
  }

  private eatPunct(value: string): boolean {
    if (this.isPunct(value)) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  private expectPunct(value: string): void {
    if (!this.eatPunct(value)) throw new SqlError(`Expected "${value}" but found "${this.peek().v}".`);
  }

  private atEnd(): boolean {
    return this.peek().k === 'eof';
  }

  /** True when every token of this statement is used. */
  isAtEnd(): boolean {
    return this.atEnd();
  }

  parseStatement(): Statement | null {
    if (this.atEnd()) return null;
    if (this.isPunct(';')) {
      this.pos += 1;
      return null;
    }
    const word = this.peek().k === 'ident' ? this.peek().v.toLowerCase() : '';
    if (word === 'select') return { t: 'select', select: this.parseSelect() };
    if (word === 'insert') return this.parseInsert();
    if (word === 'update') return this.parseUpdate();
    if (word === 'delete') return this.parseDelete();
    if (word === 'create') return this.parseCreate();
    if (word === 'alter') return this.parseAlter();
    if (word === 'drop') return this.parseDrop();
    if (word === 'pragma') return this.parsePragma();
    if (word === 'begin' || word === 'commit' || word === 'rollback') {
      this.pos = this.tokens.length - 1;
      return null;
    }
    throw new SqlError(`This store does not understand "${this.peek().v}".`);
  }

  private parsePragma(): Statement {
    this.expectWord('pragma');
    const name = this.next().v;
    let value: Expr | null = null;
    let arg: string | null = null;
    if (this.eatPunct('=')) value = this.parseExpr();
    else if (this.eatPunct('(')) {
      arg = this.next().v;
      this.expectPunct(')');
    }
    return { t: 'pragma', name, value, arg };
  }

  private parseDrop(): Statement {
    this.expectWord('drop');
    this.expectWord('table');
    const ifNot = this.isWord('if');
    if (ifNot) {
      this.pos += 1;
      this.eatWord('exists');
    }
    return { t: 'dropTable', name: this.next().v };
  }

  private parseCreate(): Statement {
    this.expectWord('create');
    let unique = false;
    if (this.eatWord('unique')) unique = true;
    if (this.eatWord('index')) {
      const ifNotExists = this.isWord('if');
      if (ifNotExists) {
        this.pos += 1;
        this.eatWord('not');
        this.eatWord('exists');
      }
      const name = this.next().v;
      this.expectWord('on');
      const table = this.next().v;
      this.expectPunct('(');
      const columns: string[] = [];
      while (!this.isPunct(')')) {
        columns.push(this.next().v);
        if (!this.eatPunct(',')) break;
      }
      this.expectPunct(')');
      return { t: 'createIndex', name, table, columns, unique, ifNotExists };
    }
    if (this.eatWord('table')) {
      const ifNotExists = this.isWord('if');
      if (ifNotExists) {
        this.pos += 1;
        this.eatWord('not');
        this.eatWord('exists');
      }
      const name = this.next().v;
      this.expectPunct('(');
      const columns: ColumnDef[] = [];
      const pk: string[] = [];
      while (!this.isPunct(')')) {
        const head = this.peek().v.toLowerCase();
        if (head === 'primary' || head === 'unique' || head === 'constraint' || head === 'foreign') {
          this.parseTableConstraint(pk);
        } else {
          const column = this.parseColumnDef(pk);
          columns.push(column);
        }
        if (!this.eatPunct(',')) break;
      }
      this.expectPunct(')');
      return { t: 'createTable', name, ifNotExists, columns, pk };
    }
    throw new SqlError('This store only creates tables and indexes.');
  }

  private parseTableConstraint(pk: string[]): void {
    if (this.eatWord('constraint')) {
      this.next();
    }
    if (this.eatWord('primary')) {
      this.expectWord('key');
      this.expectPunct('(');
      while (!this.isPunct(')')) {
        pk.push(this.next().v);
        if (!this.eatPunct(',')) break;
      }
      this.expectPunct(')');
      return;
    }
    if (this.eatWord('unique')) {
      this.expectPunct('(');
      while (!this.isPunct(')')) {
        this.next();
        if (!this.eatPunct(',')) break;
      }
      this.expectPunct(')');
      return;
    }
    // FOREIGN KEY (...) REFERENCES ... — skip to the end of this item.
    let depth = 0;
    while (!this.atEnd()) {
      if (this.isPunct('(')) depth += 1;
      else if (this.isPunct(')')) {
        if (depth === 0) break;
        depth -= 1;
        if (depth === 0) {
          this.pos += 1;
          break;
        }
      } else if (this.isPunct(',') && depth === 0) break;
      this.pos += 1;
    }
  }

  private parseColumnDef(pk: string[]): ColumnDef {
    const name = this.next().v;
    let type = '';
    while (this.peek().k === 'ident' && !CLAUSE_WORDS.has(this.peek().v.toLowerCase()) && !this.isWord('primary') && !this.isWord('not') && !this.isWord('default') && !this.isWord('unique') && !this.isWord('references') && !this.isWord('check') && !this.isWord('collate')) {
      type += this.next().v;
    }
    let notNull = false;
    let dflt: SqlValue | undefined;
    for (;;) {
      if (this.eatWord('primary')) {
        this.expectWord('key');
        pk.push(name);
        continue;
      }
      if (this.eatWord('not')) {
        this.expectWord('null');
        notNull = true;
        continue;
      }
      if (this.eatWord('unique')) continue;
      if (this.eatWord('default')) {
        dflt = this.parseDefaultValue();
        continue;
      }
      if (this.eatWord('references') || this.eatWord('check') || this.eatWord('collate')) {
        while (!this.atEnd() && !this.isPunct(',') && !this.isPunct(')')) this.pos += 1;
        continue;
      }
      break;
    }
    return { name, type, notNull, dflt };
  }

  private parseDefaultValue(): SqlValue {
    if (this.eatPunct('(')) {
      const value = this.parseDefaultValue();
      this.expectPunct(')');
      return value;
    }
    const token = this.next();
    if (token.k === 'num') return Number(token.v);
    if (token.k === 'str') return token.v;
    const word = token.v.toLowerCase();
    if (word === 'null') return null;
    if (word === 'true') return 1;
    if (word === 'false') return 0;
    if (this.eatPunct('(')) {
      while (!this.atEnd() && !this.isPunct(')')) this.pos += 1;
      this.expectPunct(')');
    }
    return token.v;
  }

  private parseAlter(): Statement {
    this.expectWord('alter');
    this.expectWord('table');
    const table = this.next().v;
    this.expectWord('add');
    this.eatWord('column');
    const column = this.parseColumnDef([]);
    return { t: 'addColumn', table, column };
  }

  private parseInsert(): Statement {
    this.expectWord('insert');
    let or: 'none' | 'ignore' | 'replace' = 'none';
    if (this.eatWord('or')) {
      if (this.eatWord('ignore')) or = 'ignore';
      else if (this.eatWord('replace')) or = 'replace';
      else throw new SqlError('Unsupported INSERT OR ... form.');
    }
    this.expectWord('into');
    const table = this.next().v;
    let columns: string[] = [];
    if (this.isPunct('(')) {
      this.pos += 1;
      while (!this.isPunct(')')) {
        columns.push(this.next().v);
        if (!this.eatPunct(',')) break;
      }
      this.expectPunct(')');
    }
    if (!this.eatWord('values')) throw new SqlError('Only INSERT ... VALUES is supported.');
    const values: Expr[][] = [];
    do {
      this.expectPunct('(');
      const row: Expr[] = [];
      while (!this.isPunct(')')) {
        row.push(this.parseExpr());
        if (!this.eatPunct(',')) break;
      }
      this.expectPunct(')');
      values.push(row);
    } while (this.eatPunct(','));
    let conflict: { columns: string[] | null; action: 'nothing' | 'update'; sets: { column: string; expr: Expr }[] } | null = null;
    if (this.eatWord('on')) {
      this.expectWord('conflict');
      let target: string[] | null = null;
      if (this.isPunct('(')) {
        this.pos += 1;
        target = [];
        while (!this.isPunct(')')) {
          target.push(this.next().v);
          if (!this.eatPunct(',')) break;
        }
        this.expectPunct(')');
      }
      this.expectWord('do');
      if (this.eatWord('nothing')) {
        conflict = { columns: target, action: 'nothing', sets: [] };
      } else {
        this.expectWord('update');
        this.expectWord('set');
        const sets: { column: string; expr: Expr }[] = [];
        do {
          const column = this.next().v;
          this.expectPunct('=');
          sets.push({ column, expr: this.parseExpr() });
        } while (this.eatPunct(','));
        conflict = { columns: target, action: 'update', sets };
      }
    }
    return { t: 'insert', table, or, columns, values, conflict };
  }

  private parseUpdate(): Statement {
    this.expectWord('update');
    if (this.eatWord('or')) this.eatWord('ignore');
    const table = this.next().v;
    this.expectWord('set');
    const sets: { column: string; expr: Expr }[] = [];
    do {
      const column = this.next().v;
      this.expectPunct('=');
      sets.push({ column, expr: this.parseExpr() });
    } while (this.eatPunct(','));
    const where = this.eatWord('where') ? this.parseExpr() : null;
    return { t: 'update', table, sets, where };
  }

  private parseDelete(): Statement {
    this.expectWord('delete');
    this.expectWord('from');
    const table = this.next().v;
    const where = this.eatWord('where') ? this.parseExpr() : null;
    return { t: 'delete', table, where };
  }

  parseSelect(): SelectAst {
    this.expectWord('select');
    const distinct = this.eatWord('distinct');
    const columns: { expr: Expr; alias: string | null }[] = [];
    for (;;) {
      const expr = this.parseExpr();
      let alias: string | null = null;
      if (this.eatWord('as')) {
        alias = this.next().v;
      } else if (this.peek().k === 'ident' && !CLAUSE_WORDS.has(this.peek().v.toLowerCase())) {
        alias = this.next().v;
      }
      columns.push({ expr, alias });
      if (!this.eatPunct(',')) break;
    }
    let from: { table: string; alias: string } | null = null;
    const joins: { left: boolean; table: string; alias: string; on: Expr | null }[] = [];
    if (this.eatWord('from')) {
      const table = this.next().v;
      const alias = this.parseAlias(table);
      from = { table, alias };
      for (;;) {
        let left = false;
        if (this.isWord('left')) {
          this.pos += 1;
          this.eatWord('outer');
          this.expectWord('join');
          left = true;
        } else if (this.isWord('inner')) {
          this.pos += 1;
          this.expectWord('join');
        } else if (this.isWord('join')) {
          this.pos += 1;
        } else break;
        const joinTable = this.next().v;
        const joinAlias = this.parseAlias(joinTable);
        let on: Expr | null = null;
        if (this.eatWord('on')) on = this.parseExpr();
        joins.push({ left, table: joinTable, alias: joinAlias, on });
      }
    }
    const where = this.eatWord('where') ? this.parseExpr() : null;
    const groupBy: Expr[] = [];
    if (this.eatWord('group')) {
      this.expectWord('by');
      do {
        groupBy.push(this.parseExpr());
      } while (this.eatPunct(','));
    }
    const having = this.eatWord('having') ? this.parseExpr() : null;
    const orderBy: { expr: Expr; desc: boolean }[] = [];
    if (this.eatWord('order')) {
      this.expectWord('by');
      do {
        const expr = this.parseExpr();
        let desc = false;
        if (this.eatWord('desc')) desc = true;
        else this.eatWord('asc');
        orderBy.push({ expr, desc });
      } while (this.eatPunct(','));
    }
    let limit: Expr | null = null;
    let offset: Expr | null = null;
    if (this.eatWord('limit')) {
      limit = this.parseExpr();
      if (this.eatWord('offset')) offset = this.parseExpr();
    } else if (this.eatWord('offset')) {
      offset = this.parseExpr();
      this.eatWord('limit');
    }
    return { t: 'select', distinct, columns, from, joins, where, groupBy, having, orderBy, limit, offset };
  }

  private parseAlias(fallback: string): string {
    if (this.eatWord('as')) return this.next().v;
    if (this.peek().k === 'ident' && !CLAUSE_WORDS.has(this.peek().v.toLowerCase())) return this.next().v;
    return fallback;
  }

  parseExpr(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.eatWord('or')) {
      left = { t: 'bin', op: 'or', l: left, r: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseNot();
    while (this.eatWord('and')) {
      left = { t: 'bin', op: 'and', l: left, r: this.parseNot() };
    }
    return left;
  }

  private parseNot(): Expr {
    if (this.eatWord('not')) return { t: 'un', op: 'not', e: this.parseNot() };
    return this.parseCompare();
  }

  private parseCompare(): Expr {
    let left = this.parseConcat();
    for (;;) {
      if (this.isPunct('=') || this.isPunct('<>') || this.isPunct('!=') || this.isPunct('<') || this.isPunct('<=') || this.isPunct('>') || this.isPunct('>=')) {
        const op = this.next().v;
        left = { t: 'bin', op, l: left, r: this.parseConcat() };
        continue;
      }
      if (this.isWord('is')) {
        this.pos += 1;
        const not = this.eatWord('not');
        if (this.eatWord('null')) {
          left = { t: 'isnull', e: left, not };
        } else {
          const right = this.parseConcat();
          left = not ? { t: 'un', op: 'not', e: { t: 'bin', op: 'is', l: left, r: right } } : { t: 'bin', op: 'is', l: left, r: right };
        }
        continue;
      }
      const notNext = this.isWord('not') && (this.isWord('like', 1) || this.isWord('in', 1) || this.isWord('between', 1));
      const not = notNext;
      if (notNext) this.pos += 1;
      if (this.eatWord('like')) {
        left = { t: 'like', e: left, pat: this.parseConcat(), not };
        continue;
      }
      if (this.eatWord('in')) {
        this.expectPunct('(');
        if (this.isWord('select')) {
          const sub = this.parseSelect();
          this.expectPunct(')');
          left = { t: 'in', e: left, list: null, sub, not };
        } else {
          const list: Expr[] = [];
          if (!this.isPunct(')')) {
            do {
              list.push(this.parseExpr());
            } while (this.eatPunct(','));
          }
          this.expectPunct(')');
          left = { t: 'in', e: left, list, sub: null, not };
        }
        continue;
      }
      if (this.eatWord('between')) {
        const lo = this.parseConcat();
        this.expectWord('and');
        const hi = this.parseConcat();
        left = { t: 'between', e: left, lo, hi, not };
        continue;
      }
      if (not) throw new SqlError('Unsupported NOT form.');
      break;
    }
    return left;
  }

  private parseConcat(): Expr {
    let left = this.parseAdd();
    while (this.isPunct('||')) {
      this.pos += 1;
      left = { t: 'bin', op: '||', l: left, r: this.parseAdd() };
    }
    return left;
  }

  private parseAdd(): Expr {
    let left = this.parseMul();
    while (this.isPunct('+') || this.isPunct('-')) {
      const op = this.next().v;
      left = { t: 'bin', op, l: left, r: this.parseMul() };
    }
    return left;
  }

  private parseMul(): Expr {
    let left = this.parseUnary();
    while (this.isPunct('*') || this.isPunct('/') || this.isPunct('%')) {
      const op = this.next().v;
      left = { t: 'bin', op, l: left, r: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): Expr {
    if (this.isPunct('-')) {
      this.pos += 1;
      return { t: 'un', op: '-', e: this.parseUnary() };
    }
    if (this.isPunct('+')) {
      this.pos += 1;
      return this.parseUnary();
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Expr {
    const token = this.peek();
    if (token.k === 'num') {
      this.pos += 1;
      return { t: 'lit', v: Number(token.v) };
    }
    if (token.k === 'str') {
      this.pos += 1;
      return { t: 'lit', v: token.v };
    }
    if (token.k === 'param') {
      this.pos += 1;
      return { t: 'param', i: this.paramIndex++ };
    }
    if (this.isPunct('(')) {
      this.pos += 1;
      if (this.isWord('select')) {
        const sub = this.parseSelect();
        this.expectPunct(')');
        return { t: 'sub', sub };
      }
      const inner = this.parseExpr();
      if (this.eatPunct(',')) {
        // A parenthesised value list is only used by IN; keep the first value.
        while (!this.isPunct(')') && !this.atEnd()) this.pos += 1;
      }
      this.expectPunct(')');
      return inner;
    }
    if (this.isPunct('*')) {
      this.pos += 1;
      return { t: 'star' };
    }
    if (token.k !== 'ident') throw new SqlError(`Unexpected "${token.v}" in the query.`);
    const word = token.v.toLowerCase();
    if (word === 'null') {
      this.pos += 1;
      return { t: 'lit', v: null };
    }
    if (word === 'true' || word === 'false') {
      this.pos += 1;
      return { t: 'lit', v: word === 'true' ? 1 : 0 };
    }
    if (word === 'case') {
      this.pos += 1;
      let operand: Expr | null = null;
      if (!this.isWord('when')) operand = this.parseExpr();
      const whens: { when: Expr; then: Expr }[] = [];
      while (this.eatWord('when')) {
        const when = this.parseExpr();
        this.expectWord('then');
        const then = this.parseExpr();
        whens.push({ when, then });
      }
      let other: Expr | null = null;
      if (this.eatWord('else')) other = this.parseExpr();
      this.expectWord('end');
      return { t: 'case', operand, whens, other };
    }
    if (word === 'cast') {
      this.pos += 1;
      this.expectPunct('(');
      const e = this.parseExpr();
      this.expectWord('as');
      let type = '';
      while (this.peek().k === 'ident' && !this.isPunct(')')) {
        type += this.next().v;
      }
      this.expectPunct(')');
      return { t: 'cast', e, type: type.toUpperCase() };
    }
    if (word === 'exists') {
      this.pos += 1;
      this.expectPunct('(');
      const sub = this.parseSelect();
      this.expectPunct(')');
      return { t: 'exists', sub };
    }
    this.pos += 1;
    if (this.isPunct('(')) {
      this.pos += 1;
      let distinct = false;
      if (this.eatWord('distinct')) distinct = true;
      const args: Expr[] = [];
      if (!this.isPunct(')')) {
        do {
          args.push(this.parseExpr());
        } while (this.eatPunct(','));
      }
      this.expectPunct(')');
      return { t: 'func', name: word, args, distinct };
    }
    if (this.isPunct('.')) {
      this.pos += 1;
      if (this.isPunct('*')) {
        this.pos += 1;
        return { t: 'star' };
      }
      const name = this.next().v;
      return { t: 'col', table: token.v, name };
    }
    return { t: 'col', table: null, name: token.v };
  }
}

// --------------------------------------------------------------- evaluation

type Scope = { row: Row; parent: Scope | null };

type Ctx = {
  scope: Scope;
  group: Row[] | null;
  outer: Ctx | null;
};

const AGGREGATES = new Set(['sum', 'count', 'min', 'max', 'avg', 'total', 'group_concat']);

function isAggregate(expr: Expr): boolean {
  switch (expr.t) {
    case 'func':
      if (AGGREGATES.has(expr.name) && !(expr.name === 'min' || expr.name === 'max') ) return true;
      if (expr.name === 'min' || expr.name === 'max') return expr.args.length <= 1;
      return expr.args.some(isAggregate);
    case 'bin':
      return isAggregate(expr.l) || isAggregate(expr.r);
    case 'un':
      return isAggregate(expr.e);
    case 'case':
      return (
        (expr.operand ? isAggregate(expr.operand) : false) ||
        expr.whens.some((item) => isAggregate(item.when) || isAggregate(item.then)) ||
        (expr.other ? isAggregate(expr.other) : false)
      );
    case 'cast':
      return isAggregate(expr.e);
    case 'in':
      return isAggregate(expr.e);
    case 'between':
      return isAggregate(expr.e);
    case 'like':
      return isAggregate(expr.e);
    case 'isnull':
      return isAggregate(expr.e);
    default:
      return false;
  }
}

function lookup(ctx: Ctx, table: string | null, name: string): SqlValue {
  const key = table ? `${table}.${name}` : name;
  let cursor: Ctx | null = ctx;
  while (cursor) {
    const row = cursor.scope.row;
    if (Object.prototype.hasOwnProperty.call(row, key)) return row[key];
    if (table) {
      // A column that the query did not qualify can still match by name.
      if (Object.prototype.hasOwnProperty.call(row, name)) {
        const qualified = Object.keys(row).some((other) => other.endsWith(`.${name}`));
        if (!qualified) return row[name];
      }
    }
    cursor = cursor.outer;
  }
  return null;
}

function toNumber(value: SqlValue): number {
  if (value === null) return 0;
  if (typeof value === 'number') return value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toText(value: SqlValue): string {
  if (value === null) return '';
  return typeof value === 'number' ? String(value) : value;
}

function compareValues(a: SqlValue, b: SqlValue): number {
  if (a === null && b === null) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  const an = typeof a === 'number' ? a : Number(a);
  const bn = typeof b === 'number' ? b : Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn)) return an === bn ? 0 : an < bn ? -1 : 1;
  const as = String(a);
  const bs = String(b);
  return as === bs ? 0 : as < bs ? -1 : 1;
}

function likeToRegExp(pattern: string): RegExp {
  let out = '^';
  for (const ch of pattern) {
    if (ch === '%') out += '[\\s\\S]*';
    else if (ch === '_') out += '[\\s\\S]';
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`${out}$`, 'i');
}

function evalExpr(expr: Expr, ctx: Ctx, params: SqlValue[]): SqlValue {
  switch (expr.t) {
    case 'lit':
      return expr.v;
    case 'param':
      return params[expr.i] ?? null;
    case 'col':
      return lookup(ctx, expr.table, expr.name);
    case 'star':
      return 1;
    case 'un':
      if (expr.op === 'not') return truthy(evalExpr(expr.e, ctx, params)) ? 0 : 1;
      return -toNumber(evalExpr(expr.e, ctx, params));
    case 'bin': {
      const op = expr.op;
      if (op === 'and') {
        const left = truthy(evalExpr(expr.l, ctx, params));
        if (!left) return 0;
        return truthy(evalExpr(expr.r, ctx, params)) ? 1 : 0;
      }
      if (op === 'or') {
        if (truthy(evalExpr(expr.l, ctx, params))) return 1;
        return truthy(evalExpr(expr.r, ctx, params)) ? 1 : 0;
      }
      const l = evalExpr(expr.l, ctx, params);
      const r = evalExpr(expr.r, ctx, params);
      if (op === '=' ) {
        if (l === null || r === null) return 0;
        return compareValues(l, r) === 0 ? 1 : 0;
      }
      if (op === 'is') {
        if (l === null || r === null) return l === r ? 1 : 0;
        return compareValues(l, r) === 0 ? 1 : 0;
      }
      if (op === '<>' || op === '!=') {
        if (l === null || r === null) return 0;
        return compareValues(l, r) === 0 ? 0 : 1;
      }
      if (op === '<') return l !== null && r !== null && compareValues(l, r) < 0 ? 1 : 0;
      if (op === '<=') return l !== null && r !== null && compareValues(l, r) <= 0 ? 1 : 0;
      if (op === '>') return l !== null && r !== null && compareValues(l, r) > 0 ? 1 : 0;
      if (op === '>=') return l !== null && r !== null && compareValues(l, r) >= 0 ? 1 : 0;
      if (op === '||') return toText(l) + toText(r);
      if (op === '+') {
        if (l === null || r === null) return null;
        return toNumber(l) + toNumber(r);
      }
      if (op === '-') {
        if (l === null || r === null) return null;
        return toNumber(l) - toNumber(r);
      }
      if (op === '*') {
        if (l === null || r === null) return null;
        return toNumber(l) * toNumber(r);
      }
      if (op === '/') {
        if (l === null || r === null) return null;
        const right = toNumber(r);
        return right === 0 ? null : toNumber(l) / right;
      }
      if (op === '%') {
        if (l === null || r === null) return null;
        const right = toNumber(r);
        return right === 0 ? null : toNumber(l) % right;
      }
      return null;
    }
    case 'in': {
      const value = evalExpr(expr.e, ctx, params);
      let hit = false;
      if (expr.list) {
        for (const item of expr.list) {
          if (compareValues(value, evalExpr(item, ctx, params)) === 0) {
            hit = true;
            break;
          }
        }
      } else if (expr.sub) {
        const rows = runSelect(expr.sub, params, ctx);
        for (const row of rows) {
          const first = Object.values(row)[0];
          if (compareValues(value, first ?? null) === 0) {
            hit = true;
            break;
          }
        }
      }
      return (expr.not ? !hit : hit) ? 1 : 0;
    }
    case 'between': {
      const value = evalExpr(expr.e, ctx, params);
      const lo = evalExpr(expr.lo, ctx, params);
      const hi = evalExpr(expr.hi, ctx, params);
      const inside = value !== null && lo !== null && hi !== null && compareValues(value, lo) >= 0 && compareValues(value, hi) <= 0;
      return (expr.not ? !inside : inside) ? 1 : 0;
    }
    case 'isnull': {
      const value = evalExpr(expr.e, ctx, params);
      const empty = value === null;
      return (expr.not ? !empty : empty) ? 1 : 0;
    }
    case 'like': {
      const value = evalExpr(expr.e, ctx, params);
      const pattern = evalExpr(expr.pat, ctx, params);
      if (value === null || pattern === null) return 0;
      const hit = likeToRegExp(String(pattern)).test(String(value));
      return (expr.not ? !hit : hit) ? 1 : 0;
    }
    case 'exists': {
      const rows = runSelect(expr.sub, params, ctx);
      return rows.length ? 1 : 0;
    }
    case 'sub': {
      const rows = runSelect(expr.sub, params, ctx);
      if (!rows.length) return null;
      const first = Object.values(rows[0])[0];
      return first ?? null;
    }
    case 'cast': {
      const value = evalExpr(expr.e, ctx, params);
      if (value === null) return null;
      if (/INT/.test(expr.type)) return Math.trunc(toNumber(value));
      if (/REAL|FLOA|DOUB|NUM|DEC/.test(expr.type)) return toNumber(value);
      return toText(value);
    }
    case 'case': {
      const operand = expr.operand ? evalExpr(expr.operand, ctx, params) : null;
      for (const item of expr.whens) {
        const when = evalExpr(item.when, ctx, params);
        const hit = expr.operand ? compareValues(operand, when) === 0 : truthy(when);
        if (hit) return evalExpr(item.then, ctx, params);
      }
      return expr.other ? evalExpr(expr.other, ctx, params) : null;
    }
    case 'func':
      return evalFunction(expr, ctx, params);
    default:
      return null;
  }
}

function evalFunction(expr: Extract<Expr, { t: 'func' }>, ctx: Ctx, params: SqlValue[]): SqlValue {
  const name = expr.name;
  if (AGGREGATES.has(name)) {
    const multiArg = (name === 'min' || name === 'max') && expr.args.length > 1;
    if (!multiArg) {
      const rows = ctx.group !== null ? ctx.group : [ctx.scope.row];
      return evalAggregate(name, expr, rows, ctx, params);
    }
  }
  const args = expr.args.map((arg) => evalExpr(arg, ctx, params));
  switch (name) {
    case 'coalesce':
      for (const value of args) if (value !== null) return value;
      return null;
    case 'ifnull':
      return args[0] ?? args[1] ?? null;
    case 'nullif':
      return compareValues(args[0] ?? null, args[1] ?? null) === 0 ? null : (args[0] ?? null);
    case 'abs': {
      const value = args[0];
      return value === null ? null : Math.abs(toNumber(value));
    }
    case 'round': {
      const value = args[0];
      if (value === null) return null;
      const digits = args[1] === null || args[1] === undefined ? 0 : toNumber(args[1]);
      const factor = 10 ** digits;
      return Math.round(toNumber(value) * factor) / factor;
    }
    case 'lower':
      return args[0] === null ? null : toText(args[0]).toLowerCase();
    case 'upper':
      return args[0] === null ? null : toText(args[0]).toUpperCase();
    case 'length':
      return args[0] === null ? null : toText(args[0]).length;
    case 'trim':
      return args[0] === null ? null : toText(args[0]).trim();
    case 'substr':
    case 'substring': {
      const value = toText(args[0]);
      const start = toNumber(args[1] ?? 1);
      const from = start >= 0 ? start - 1 : value.length + start;
      if (args.length < 3) return value.slice(from);
      const length = toNumber(args[2]);
      return value.slice(from, from + Math.max(0, length));
    }
    case 'min':
      return args.reduce<SqlValue>((best, value) => (best === null || compareValues(value, best) < 0 ? value : best), null);
    case 'max':
      return args.reduce<SqlValue>((best, value) => (best === null || compareValues(value, best) > 0 ? value : best), null);
    case 'random':
      return Math.random();
    case 'typeof': {
      const value = args[0];
      if (value === null) return 'null';
      return typeof value === 'number' ? 'integer' : 'text';
    }
    default:
      throw new SqlError(`This store does not understand the function ${name}().`);
  }
}

function evalAggregate(name: string, expr: Extract<Expr, { t: 'func' }>, rows: Row[], ctx: Ctx, params: SqlValue[]): SqlValue {
  const values: SqlValue[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const inner: Ctx = { scope: { row, parent: null }, group: null, outer: ctx.outer };
    if (expr.args.length === 0) {
      values.push(1);
      continue;
    }
    const value = evalExpr(expr.args[0], inner, params);
    if (expr.distinct) {
      const key = `${typeof value}:${String(value)}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    values.push(value);
  }
  if (name === 'count') {
    if (expr.args.length === 0) return rows.length;
    return values.filter((value) => value !== null).length;
  }
  if (name === 'group_concat') {
    return values.filter((value) => value !== null).map((value) => toText(value)).join(',');
  }
  const numbers = values.filter((value) => value !== null);
  if (!numbers.length) return null;
  if (name === 'sum' || name === 'total') {
    const total = numbers.reduce<number>((sum, value) => sum + toNumber(value), 0);
    return name === 'total' ? total : total;
  }
  if (name === 'avg') {
    return numbers.reduce<number>((sum, value) => sum + toNumber(value), 0) / numbers.length;
  }
  if (name === 'min') return numbers.reduce<SqlValue>((best, value) => (best === null || compareValues(value, best) < 0 ? value : best), null);
  return numbers.reduce<SqlValue>((best, value) => (best === null || compareValues(value, best) > 0 ? value : best), null);
}

function truthy(value: SqlValue): boolean {
  if (value === null) return false;
  if (typeof value === 'number') return value !== 0;
  const parsed = Number(value);
  if (value.trim() !== '' && Number.isFinite(parsed)) return parsed !== 0;
  return true;
}

// --------------------------------------------------------------- the store

export class SqlDatabase {
  private tables = new Map<string, TableDef>();
  private indexes = new Map<string, IndexDef>();
  private userVersion = 0;
  private txDepth = 0;
  private txBackup: Map<string, Map<string, Row>> | null = null;
  private lastInsertRowId = 0;

  /** Runs one or more statements. Used for the schema and for bulk work. */
  exec(sql: string): void {
    const previous = currentDatabase;
    currentDatabase = this;
    try {
      for (const chunk of splitStatements(sql)) {
        const parser = new Parser(chunk);
        while (!parser.isAtEnd()) {
          const statement = parser.parseStatement();
          if (!statement) break;
          this.runStatement(statement, []);
        }
      }
    } finally {
      currentDatabase = previous;
    }
  }

  all<T = Row>(sql: string, params: SqlValue[] = []): T[] {
    const rows = this.query(sql, params);
    return rows as unknown as T[];
  }

  get<T = Row>(sql: string, params: SqlValue[] = []): T | null {
    const rows = this.query(sql, params);
    return (rows[0] as unknown as T) ?? null;
  }

  run(sql: string, params: SqlValue[] = []): { changes: number; lastInsertRowId: number } {
    const previous = currentDatabase;
    currentDatabase = this;
    try {
      const statement = this.parseOne(sql);
      return this.runStatement(statement, params);
    } finally {
      currentDatabase = previous;
    }
  }

  begin(): void {
    if (this.txDepth === 0) {
      this.txBackup = new Map();
      for (const [name, table] of this.tables) this.txBackup.set(name, new Map(table.rows));
    }
    this.txDepth += 1;
  }

  commit(): void {
    this.txDepth = Math.max(0, this.txDepth - 1);
    if (this.txDepth === 0) this.txBackup = null;
  }

  rollback(): void {
    if (this.txBackup) {
      for (const [name, rows] of this.txBackup) {
        const table = this.tables.get(name);
        if (table) table.rows = new Map(rows);
      }
    }
    this.txDepth = 0;
    this.txBackup = null;
  }

  columns(table: string): { name: string; type: string; notnull: number; dflt_value: string | null; pk: number }[] {
    const def = this.table(table);
    if (!def) return [];
    return def.columns.map((column, index) => ({
      name: column.name,
      type: column.type || 'TEXT',
      notnull: column.notNull ? 1 : 0,
      dflt_value: column.dflt === undefined ? null : column.dflt === null ? 'NULL' : String(column.dflt),
      pk: def.pk.indexOf(column.name) >= 0 ? def.pk.indexOf(column.name) + 1 : 0,
    }));
  }

  tableNames(): string[] {
    return [...this.tables.keys()].sort();
  }

  /** Removes every row, or every row outside the named tables. */
  clearAll(keepTables: string[] = []): void {
    const keep = new Set(keepTables);
    for (const [name, table] of this.tables) {
      if (keep.has(name)) continue;
      table.rows.clear();
    }
  }

  private parseOne(sql: string): Statement {
    const chunks = splitStatements(sql);
    if (chunks.length !== 1) throw new SqlError('One statement is expected here.');
    const parser = new Parser(chunks[0]);
    const statement = parser.parseStatement();
    if (!statement) throw new SqlError('The statement is empty.');
    return statement;
  }

  private query(sql: string, params: SqlValue[]): Row[] {
    const previous = currentDatabase;
    currentDatabase = this;
    try {
      const statement = this.parseOne(sql);
      if (statement.t === 'pragma') {
        const name = statement.name.toLowerCase();
        if (name === 'table_info' && statement.arg) return this.columns(statement.arg) as unknown as Row[];
        if (name === 'user_version') return [{ user_version: this.userVersion }];
        return [];
      }
      if (statement.t !== 'select') {
        this.runStatement(statement, params);
        return [];
      }
      return runSelect(statement.select, params, null, this);
    } finally {
      currentDatabase = previous;
    }
  }

  private table(name: string): TableDef | undefined {
    const lower = name.toLowerCase();
    if (lower === 'sqlite_master' || lower === 'sqlite_schema') return this.masterTable();
    return this.tables.get(lower);
  }

  private masterTable(): TableDef {
    const rows = new Map<string, Row>();
    for (const [name, table] of this.tables) {
      rows.set(`table:${name}`, {
        type: 'table',
        name,
        tbl_name: name,
        sql: `CREATE TABLE ${name} (${table.columns.map((column) => column.name).join(', ')})`,
      });
    }
    for (const [name, index] of this.indexes) {
      rows.set(`index:${name}`, { type: 'index', name, tbl_name: index.table, sql: `CREATE INDEX ${name}` });
    }
    return { name: 'sqlite_master', columns: [], pk: [], rows };
  }

  requireTable(name: string): TableDef {
    const table = this.table(name);
    if (!table) throw new SqlError(`no such table: ${name}`);
    return table;
  }

  private runStatement(statement: Statement, params: SqlValue[]): { changes: number; lastInsertRowId: number } {
    switch (statement.t) {
      case 'select':
        runSelect(statement.select, params, null, this);
        return { changes: 0, lastInsertRowId: this.lastInsertRowId };
      case 'createTable': {
        const key = statement.name.toLowerCase();
        if (this.tables.has(key)) {
          if (statement.ifNotExists) return { changes: 0, lastInsertRowId: 0 };
          throw new SqlError(`table ${statement.name} already exists`);
        }
        this.tables.set(key, {
          name: statement.name,
          columns: statement.columns,
          pk: statement.pk,
          rows: new Map(),
        });
        return { changes: 0, lastInsertRowId: 0 };
      }
      case 'addColumn': {
        const table = this.requireTable(statement.table);
        if (!table.columns.some((column) => column.name === statement.column.name)) {
          table.columns.push(statement.column);
          if (statement.column.dflt !== undefined) {
            for (const row of table.rows.values()) {
              row[statement.column.name] = statement.column.dflt;
            }
          }
        }
        return { changes: 0, lastInsertRowId: 0 };
      }
      case 'createIndex': {
        const key = statement.name.toLowerCase();
        if (this.indexes.has(key) && statement.ifNotExists) return { changes: 0, lastInsertRowId: 0 };
        this.indexes.set(key, {
          name: statement.name,
          table: statement.table.toLowerCase(),
          columns: statement.columns,
          unique: statement.unique,
        });
        return { changes: 0, lastInsertRowId: 0 };
      }
      case 'dropTable': {
        this.tables.delete(statement.name.toLowerCase());
        return { changes: 0, lastInsertRowId: 0 };
      }
      case 'pragma': {
        if (statement.name.toLowerCase() === 'user_version' && statement.value) {
          this.userVersion = toNumber(evalExpr(statement.value, emptyCtx(), params));
        }
        return { changes: 0, lastInsertRowId: this.userVersion };
      }
      case 'insert':
        return this.insert(statement, params);
      case 'update':
        return this.update(statement, params);
      case 'delete':
        return this.delete(statement, params);
      default:
        return { changes: 0, lastInsertRowId: 0 };
    }
  }

  private insert(
    statement: Extract<Statement, { t: 'insert' }>,
    params: SqlValue[],
  ): { changes: number; lastInsertRowId: number } {
    const table = this.requireTable(statement.table);
    const names = statement.columns.length ? statement.columns : table.columns.map((column) => column.name);
    let changes = 0;
    for (const valueRow of statement.values) {
      const row: Row = {};
      for (const column of table.columns) {
        if (column.dflt !== undefined) row[column.name] = column.dflt;
        else row[column.name] = null;
      }
      const ctx = emptyCtx();
      names.forEach((name, index) => {
        const expr = valueRow[index];
        if (!expr) return;
        row[name] = evalExpr(expr, ctx, params);
      });
      for (const column of table.columns) {
        if (column.notNull && (row[column.name] === null || row[column.name] === undefined)) {
          throw new SqlError(`NOT NULL constraint failed: ${table.name}.${column.name}`);
        }
      }

      const conflictKey = this.findConflict(table, row);
      if (conflictKey) {
        if (statement.conflict && statement.conflict.action === 'update') {
          const existing = table.rows.get(conflictKey);
          if (existing) {
            const merged: Row = { ...row };
            for (const [key, value] of Object.entries(existing)) {
              merged[`excluded.${key}`] = row[key] ?? null;
              merged[key] = value;
            }
            for (const [key, value] of Object.entries(row)) merged[`excluded.${key}`] = value;
            const next: Row = { ...existing };
            const inner: Ctx = { scope: { row: merged, parent: null }, group: null, outer: null };
            for (const set of statement.conflict.sets) {
              next[set.column] = evalExpr(set.expr, inner, params);
            }
            table.rows.set(conflictKey, next);
            changes += 1;
          }
          continue;
        }
        if (statement.conflict && statement.conflict.action === 'nothing') continue;
        if (statement.or === 'ignore') continue;
        if (statement.or === 'replace') {
          table.rows.delete(conflictKey);
        } else {
          throw new SqlError(`UNIQUE constraint failed: ${table.name}.${conflictKey}`);
        }
      }
      const insertKey = this.rowKey(table, row);
      table.rows.set(insertKey, row);
      this.lastInsertRowId += 1;
      changes += 1;
    }
    return { changes, lastInsertRowId: this.lastInsertRowId };
  }

  private update(
    statement: Extract<Statement, { t: 'update' }>,
    params: SqlValue[],
  ): { changes: number; lastInsertRowId: number } {
    const table = this.requireTable(statement.table);
    let changes = 0;
    const updates: { key: string; row: Row }[] = [];
    for (const [key, existing] of table.rows) {
      const ctx: Ctx = { scope: { row: existing, parent: null }, group: null, outer: null };
      if (statement.where && !truthy(evalExpr(statement.where, ctx, params))) continue;
      const next: Row = { ...existing };
      for (const set of statement.sets) {
        next[set.column] = evalExpr(set.expr, ctx, params);
      }
      updates.push({ key, row: next });
    }
    for (const item of updates) {
      const conflict = this.findConflict(table, item.row, item.key);
      if (conflict) throw new SqlError(`UNIQUE constraint failed: ${table.name}.${conflict}`);
      const nextKey = this.rowKey(table, item.row);
      if (nextKey === item.key) {
        table.rows.set(item.key, item.row);
      } else {
        table.rows.delete(item.key);
        table.rows.set(nextKey, item.row);
      }
      changes += 1;
    }
    return { changes, lastInsertRowId: this.lastInsertRowId };
  }

  private delete(
    statement: Extract<Statement, { t: 'delete' }>,
    params: SqlValue[],
  ): { changes: number; lastInsertRowId: number } {
    const table = this.requireTable(statement.table);
    let changes = 0;
    for (const [key, row] of [...table.rows]) {
      const ctx: Ctx = { scope: { row, parent: null }, group: null, outer: null };
      if (statement.where && !truthy(evalExpr(statement.where, ctx, params))) continue;
      table.rows.delete(key);
      changes += 1;
    }
    return { changes, lastInsertRowId: this.lastInsertRowId };
  }

  /** The key of the row that this insert would replace, if any. */
  private findConflict(table: TableDef, row: Row, selfKey?: string): string | null {
    const pkKey = this.rowKey(table, row);
    if (pkKey !== selfKey && table.rows.has(pkKey)) return pkKey;
    for (const index of this.indexes.values()) {
      if (!index.unique || index.table !== table.name.toLowerCase()) continue;
      const values = index.columns.map((column) => row[column] ?? null);
      if (values.some((value) => value === null)) continue;
      for (const [key, other] of table.rows) {
        if (key === selfKey) continue;
        if (index.columns.every((column, position) => compareValues(other[column] ?? null, values[position]) === 0)) return key;
      }
    }
    return null;
  }

  private rowKey(table: TableDef, row: Row): string {
    if (!table.pk.length) return `row:${this.lastInsertRowId + 1}:${Math.random()}`;
    return table.pk.map((column) => String(row[column] ?? '')).join('\u0001');
  }
}

function emptyCtx(): Ctx {
  return { scope: { row: {}, parent: null }, group: null, outer: null };
}

function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (let index = 0; index < sql.length; index += 1) {
    const ch = sql[index];
    if (quote) {
      current += ch;
      if (ch === quote) {
        if (sql[index + 1] === quote) {
          current += sql[index + 1];
          index += 1;
        } else {
          quote = null;
        }
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === ';') {
      if (current.trim()) out.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) out.push(current);
  return out;
}

// ---------------------------------------------------------------- SELECT run

function runSelect(ast: SelectAst, params: SqlValue[], outer: Ctx | null, db?: SqlDatabase): Row[] {
  const store = db ?? currentDatabase;
  if (!store) throw new SqlError('No store is open.');

  const sources: { table: TableDef; alias: string }[] = [];
  if (ast.from) sources.push({ table: store.requireTable(ast.from.table), alias: ast.from.alias });
  for (const join of ast.joins) sources.push({ table: store.requireTable(join.table), alias: join.alias });

  let scopes: Scope[] = [{ row: {}, parent: null }];
  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    const join = index === 0 ? null : ast.joins[index - 1];
    const next: Scope[] = [];
    for (const parent of scopes) {
      let matched = false;
      for (const row of source.table.rows.values()) {
        const merged: Row = { ...parent.row };
        for (const column of source.table.columns) {
          const value = row[column.name] ?? null;
          merged[column.name] = value;
          merged[`${source.alias}.${column.name}`] = value;
          merged[`${source.table.name}.${column.name}`] = value;
        }
        const scope: Scope = { row: merged, parent: null };
        if (join?.on) {
          const ctx: Ctx = { scope, group: null, outer };
          if (!truthy(evalExpr(join.on, ctx, params))) continue;
        }
        matched = true;
        next.push(scope);
      }
      if (!matched && join?.left) {
        const merged: Row = { ...parent.row };
        next.push({ row: merged, parent: null });
      }
    }
    scopes = next;
  }

  let filtered = scopes;
  if (ast.where) {
    filtered = scopes.filter((scope) => truthy(evalExpr(ast.where as Expr, { scope, group: null, outer }, params)));
  }

  const aliases = new Map<string, Expr>();
  for (const column of ast.columns) {
    if (column.alias) aliases.set(column.alias.toLowerCase(), column.expr);
  }
  const groupExprs = ast.groupBy.map((expr) => {
    if (expr.t === 'col' && !expr.table) {
      const alias = aliases.get(expr.name.toLowerCase());
      if (alias) return alias;
    }
    return expr;
  });
  const grouped =
    groupExprs.length > 0 ||
    ast.columns.some((column) => isAggregate(column.expr)) ||
    (ast.having ? isAggregate(ast.having) : false);

  type OutRow = { row: Row; sort: SqlValue[] };
  const outRows: OutRow[] = [];

  const starNames: string[] = [];
  for (const source of sources) for (const column of source.table.columns) starNames.push(column.name);

  const produce = (group: Row[] | null, firstRow: Row) => {
    const scope: Scope = { row: firstRow, parent: null };
    const ctx: Ctx = { scope, group, outer };
    const out: Row = {};
    ast.columns.forEach((column, index) => {
      if (column.expr.t === 'star') {
        // A star copies only the table columns, not the inner lookup keys.
        for (const name of starNames) out[name] = firstRow[name] ?? null;
        return;
      }
      const value = evalExpr(column.expr, ctx, params);
      const name = column.alias ?? defaultName(column.expr, index);
      out[name] = value;
    });
    if (ast.having) {
      const havingCtx: Ctx = { scope: { row: out, parent: null }, group, outer };
      if (!truthy(evalExpr(ast.having, havingCtx, params))) return;
    }
    const sort: SqlValue[] = [];
    for (const order of ast.orderBy) {
      let expr = order.expr;
      if (expr.t === 'col' && !expr.table) {
        const alias = aliases.get(expr.name.toLowerCase());
        if (alias) expr = alias;
      }
      sort.push(evalExpr(expr, ctx, params));
    }
    outRows.push({ row: out, sort });
  };

  if (grouped) {
    const groups = new Map<string, Row[]>();
    for (const scope of filtered) {
      const ctx: Ctx = { scope, group: null, outer };
      const key = groupExprs.length
        ? groupExprs.map((expr) => `${typeof evalExpr(expr, ctx, params)}:${String(evalExpr(expr, ctx, params))}`).join('\u0001')
        : '';
      const list = groups.get(key) ?? [];
      list.push(scope.row);
      groups.set(key, list);
    }
    if (!groups.size && !groupExprs.length) groups.set('', []);
    for (const rows of groups.values()) produce(rows, rows[0] ?? {});
  } else {
    for (const scope of filtered) produce(null, scope.row);
  }

  if (ast.orderBy.length) {
    outRows.sort((a, b) => {
      for (let index = 0; index < ast.orderBy.length; index += 1) {
        const order = ast.orderBy[index];
        const result = compareValues(a.sort[index] ?? null, b.sort[index] ?? null);
        if (result !== 0) return order.desc ? -result : result;
      }
      return 0;
    });
  }

  let result = outRows.map((item) => item.row);
  if (ast.distinct) {
    const seen = new Set<string>();
    result = result.filter((row) => {
      const key = JSON.stringify(row);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  const offset = ast.offset ? toNumber(evalExpr(ast.offset, emptyCtx(), params)) : 0;
  const limit = ast.limit ? toNumber(evalExpr(ast.limit, emptyCtx(), params)) : -1;
  if (offset > 0) result = result.slice(offset);
  if (limit >= 0) result = result.slice(0, limit);
  return result;
}

function defaultName(expr: Expr, index: number): string {
  if (expr.t === 'col') return expr.name;
  if (expr.t === 'func') return expr.name.toLowerCase();
  return `column${index + 1}`;
}

/** The store that the free-standing select runner uses for sub-queries. */
let currentDatabase: SqlDatabase | null = null;

export function setCurrentDatabase(db: SqlDatabase | null): void {
  currentDatabase = db;
}
