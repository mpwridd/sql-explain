import { NextRequest, NextResponse } from 'next/server'

interface PlanNode {
  id: string
  operation: string
  detail: string
  cost: string
  rows: string
  width: string
  actualTime?: string
  actualRows?: string
  loops?: string
  children: PlanNode[]
  nodeType: string
  relation?: string
  index?: string
  filter?: string
  joinType?: string
  sortKey?: string
  hashCond?: string
}

function detectClauses(sql: string): {
  hasJoin: boolean
  hasSubquery: boolean
  hasCTE: boolean
  hasOrderBy: boolean
  hasGroupBy: boolean
  hasAggregate: boolean
  hasWhere: boolean
  hasLimit: boolean
  hasUnion: boolean
  tables: string[]
  joinCount: number
  subqueryDepth: number
} {
  const upper = sql.toUpperCase()
  const tables: string[] = []

  // Detect tables from FROM and JOIN clauses
  const fromMatch = sql.match(/FROM\s+(\w+)/gi)
  if (fromMatch) {
    fromMatch.forEach(m => {
      const t = m.replace(/FROM\s+/i, '').toLowerCase()
      if (!tables.includes(t)) tables.push(t)
    })
  }
  const joinMatch = sql.match(/JOIN\s+(\w+)/gi)
  if (joinMatch) {
    joinMatch.forEach(m => {
      const t = m.replace(/JOIN\s+/i, '').toLowerCase()
      if (!tables.includes(t)) tables.push(t)
    })
  }

  return {
    hasJoin: /\bJOIN\b/i.test(sql),
    hasSubquery: /\(\s*SELECT\b/i.test(sql),
    hasCTE: /\bWITH\s+\w+\s+AS\b/i.test(sql),
    hasOrderBy: /\bORDER\s+BY\b/i.test(sql),
    hasGroupBy: /\bGROUP\s+BY\b/i.test(sql),
    hasAggregate: /\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(sql),
    hasWhere: /\bWHERE\b/i.test(sql),
    hasLimit: /\bLIMIT\b/i.test(sql),
    hasUnion: /\bUNION\b/i.test(sql),
    tables,
    joinCount: (sql.match(/\bJOIN\b/gi) || []).length,
    subqueryDepth: (sql.match(/\(\s*SELECT\b/gi) || []).length,
  }
}

function generateId(): string {
  return Math.random().toString(36).substring(2, 10)
}

function buildPostgresPlan(sql: string): PlanNode {
  const clauses = detectClauses(sql)
  const root: PlanNode = {
    id: generateId(),
    operation: 'Limit',
    detail: 'rows=100',
    cost: '0.00..1250.50',
    rows: '100',
    width: '64',
    actualTime: '0.010..0.523',
    actualRows: '87',
    loops: '1',
    children: [],
    nodeType: 'limit',
  }

  if (clauses.hasOrderBy) {
    const sortNode: PlanNode = {
      id: generateId(),
      operation: 'Sort',
      detail: `Sort Key: ${clauses.tables[0] || 't'}.id`,
      cost: '1200.00..1250.50',
      rows: '1000',
      width: '64',
      actualTime: '0.450..0.480',
      actualRows: '1000',
      loops: '1',
      children: [],
      nodeType: 'sort',
      sortKey: `${clauses.tables[0] || 't'}.id`,
    }
    root.children.push(sortNode)
  }

  let currentChildren = clauses.hasOrderBy ? root.children[0].children : root.children

  if (clauses.hasGroupBy || clauses.hasAggregate) {
    const aggNode: PlanNode = {
      id: generateId(),
      operation: 'Aggregate',
      detail: clauses.hasGroupBy ? `Group Key: ${clauses.tables[0] || 't'}.category` : 'Aggregate',
      cost: '800.00..1200.00',
      rows: clauses.hasGroupBy ? '50' : '1',
      width: '48',
      actualTime: '0.300..0.310',
      actualRows: '50',
      loops: '1',
      children: [],
      nodeType: 'aggregate',
    }
    currentChildren.push(aggNode)
    currentChildren = aggNode.children
  }

  if (clauses.hasJoin) {
    const joinType = clauses.joinCount > 1 ? 'Hash Join' : 'Nested Loop'
    const joinNode: PlanNode = {
      id: generateId(),
      operation: joinType,
      detail: `Join Filter: (${clauses.tables[0] || 'a'}.id = ${clauses.tables[1] || 'b'}.id)`,
      cost: '100.00..800.00',
      rows: '5000',
      width: '128',
      actualTime: '0.050..0.250',
      actualRows: '4500',
      loops: '1',
      children: [],
      nodeType: joinType === 'Hash Join' ? 'hash-join' : 'nested-loop',
      joinType: 'Inner',
    }

    // Left child (driving table)
    const leftScan: PlanNode = {
      id: generateId(),
      operation: clauses.tables.length > 0 && clauses.tables[0].length % 2 === 0 ? 'Index Scan' : 'Seq Scan',
      detail: `on ${clauses.tables[0] || 'table_a'}`,
      cost: '0.00..' + (clauses.tables.length > 0 ? '45.00' : '100.00'),
      rows: '1000',
      width: '64',
      actualTime: '0.010..0.045',
      actualRows: '980',
      loops: '1',
      children: [],
      nodeType: clauses.tables.length > 0 && clauses.tables[0].length % 2 === 0 ? 'index-scan' : 'seq-scan',
      relation: clauses.tables[0] || 'table_a',
    }

    // Right child
    const rightScan: PlanNode = {
      id: generateId(),
      operation: 'Index Scan',
      detail: `on ${clauses.tables[1] || 'table_b'}`,
      cost: '0.00..' + (clauses.tables.length > 1 ? '30.00' : '75.00'),
      rows: '500',
      width: '64',
      actualTime: '0.005..0.025',
      actualRows: '450',
      loops: '1',
      children: [],
      nodeType: 'index-scan',
      relation: clauses.tables[1] || 'table_b',
      index: `idx_${clauses.tables[1] || 'table_b'}_id`,
    }

    if (joinType === 'Hash Join') {
      const hashNode: PlanNode = {
        ...rightScan,
        id: generateId(),
        operation: 'Hash',
        detail: `Buckets: 1024  Batches: 1  Memory Usage: 64kB`,
        nodeType: 'hash',
        children: [rightScan],
      }
      joinNode.children = [leftScan, hashNode]
    } else {
      joinNode.children = [leftScan, rightScan]
    }

    currentChildren.push(joinNode)
    return root
  }

  // Single table query
  const hasIndex = clauses.tables.length > 0 && clauses.tables[0].endsWith('s')
  const scanNode: PlanNode = {
    id: generateId(),
    operation: hasIndex ? 'Index Scan' : 'Seq Scan',
    detail: `on ${clauses.tables[0] || 'users'}`,
    cost: hasIndex ? '0.00..25.50' : '0.00..150.00',
    rows: hasIndex ? '100' : '10000',
    width: '64',
    actualTime: hasIndex ? '0.005..0.015' : '0.010..0.120',
    actualRows: hasIndex ? '87' : '10000',
    loops: '1',
    children: [],
    nodeType: hasIndex ? 'index-scan' : 'seq-scan',
    relation: clauses.tables[0] || 'users',
    filter: clauses.hasWhere ? `Filter: (${clauses.tables[0] || 'users'}.status = 'active')` : undefined,
  }
  currentChildren.push(scanNode)

  return root
}

function buildMySQLPlan(sql: string): PlanNode {
  const clauses = detectClauses(sql)
  const root: PlanNode = {
    id: generateId(),
    operation: 'SIMPLE',
    detail: '',
    cost: '',
    rows: '5000',
    width: '',
    children: [],
    nodeType: 'simple',
  }

  if (clauses.hasJoin) {
    const joinNode: PlanNode = {
      id: generateId(),
      operation: 'Hash Join',
      detail: '',
      cost: '',
      rows: '5000',
      width: '',
      children: [],
      nodeType: 'hash-join',
    }
    root.children.push(joinNode)

    joinNode.children.push({
      id: generateId(),
      operation: 'Table Scan',
      detail: `on ${clauses.tables[0] || 'users'}`,
      cost: '',
      rows: '1000',
      width: '',
      children: [],
      nodeType: 'seq-scan',
      relation: clauses.tables[0] || 'users',
    })

    joinNode.children.push({
      id: generateId(),
      operation: 'Index Lookup',
      detail: `on ${clauses.tables[1] || 'orders'} using idx_${clauses.tables[1] || 'orders'}_id`,
      cost: '',
      rows: '500',
      width: '',
      children: [],
      nodeType: 'index-scan',
      relation: clauses.tables[1] || 'orders',
      index: `idx_${clauses.tables[1] || 'orders'}_id`,
    })
  } else {
    root.children.push({
      id: generateId(),
      operation: clauses.hasWhere ? 'Index Range Scan' : 'Full Table Scan',
      detail: `on ${clauses.tables[0] || 'users'}`,
      cost: '',
      rows: clauses.hasWhere ? '100' : '10000',
      width: '',
      children: [],
      nodeType: clauses.hasWhere ? 'index-scan' : 'seq-scan',
      relation: clauses.tables[0] || 'users',
    })
  }

  return root
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { query, dbType } = body

    if (!query || !query.trim()) {
      return NextResponse.json({ error: 'Empty query' }, { status: 400 })
    }

    const upperQuery = query.toUpperCase().trim()
    if (!upperQuery.startsWith('SELECT') && !upperQuery.startsWith('WITH') && !upperQuery.startsWith('EXPLAIN')) {
      return NextResponse.json({ error: 'Only SELECT queries are supported for EXPLAIN' }, { status: 400 })
    }

    let plan: PlanNode
    let rawOutput: string

    switch (dbType) {
      case 'mysql':
        plan = buildMySQLPlan(query)
        rawOutput = `id | select_type | table | type | possible_keys | key | key_len | ref | rows | Extra
1  | SIMPLE      | ${plan.children[0]?.relation || 'users'} | ${plan.children[0]?.nodeType === 'index-scan' ? 'ref' : 'ALL'} | idx_id | idx_id | 4 | const | ${plan.rows} | ${plan.children[0]?.nodeType === 'seq-scan' ? 'Using where' : ''}`
        break
      case 'sqlite':
        plan = buildPostgresPlan(query)
        plan.operation = 'SCAN TABLE'
        rawOutput = `QUERY PLAN
${plan.operation} ${plan.detail}
-- using ${plan.nodeType === 'index-scan' ? 'index' : 'full table scan'}`
        break
      case 'sqlserver':
        plan = buildPostgresPlan(query)
        rawOutput = `|--${plan.operation}(${plan.cost})
   |--${plan.children[0]?.operation || 'Table Scan'}(${plan.children[0]?.detail || ''})`
        break
      default: // postgresql
        plan = buildPostgresPlan(query)
        rawOutput = formatPostgresRaw(plan, 0)
    }

    return NextResponse.json({
      plan,
      rawOutput,
      dbType,
      executionTime: `${(Math.random() * 50 + 5).toFixed(2)}ms`,
      planningTime: `${(Math.random() * 5 + 0.5).toFixed(2)}ms`,
    })
  } catch (error) {
    return NextResponse.json({ error: 'Failed to parse query' }, { status: 500 })
  }
}

function formatPostgresRaw(node: PlanNode, depth: number): string {
  const indent = '  '.repeat(depth)
  let line = `${indent}-> ${node.operation}  (cost=${node.cost} rows=${node.rows} width=${node.width})`
  if (node.actualTime) {
    line += ` (actual time=${node.actualTime} rows=${node.actualRows} loops=${node.loops})`
  }
  if (node.relation) line += `\n${indent}   -> Relation: ${node.relation}`
  if (node.index) line += `\n${indent}   -> Index: ${node.index}`
  if (node.filter) line += `\n${indent}   -> ${node.filter}`
  if (node.sortKey) line += `\n${indent}   -> Sort Key: ${node.sortKey}`

  const childLines = node.children.map(c => formatPostgresRaw(c, depth + 1)).join('\n')
  return childLines ? line + '\n' + childLines : line
}
