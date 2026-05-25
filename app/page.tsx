'use client'

import { useState, useEffect, useCallback, useRef } from 'react'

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

interface Analysis {
  score: number
  estimatedTime: string
  bottlenecks: string[]
  suggestions: string[]
  indexRecommendations: string[]
  summary: string
}

type DbType = 'postgresql' | 'mysql' | 'sqlite' | 'sqlserver'

const SAMPLE_QUERIES: Record<string, { label: string; query: string }> = {
  simple: {
    label: 'Simple SELECT',
    query: `SELECT id, name, email, created_at\nFROM users\nWHERE status = 'active'\nAND created_at > '2024-01-01'\nLIMIT 100;`,
  },
  join: {
    label: 'JOIN Query',
    query: `SELECT u.name, u.email, o.total, o.status\nFROM users u\nINNER JOIN orders o ON u.id = o.user_id\nWHERE o.status = 'completed'\nAND o.created_at > '2024-01-01'\nORDER BY o.total DESC\nLIMIT 50;`,
  },
  subquery: {
    label: 'Subquery',
    query: `SELECT id, name, email\nFROM users\nWHERE id IN (\n  SELECT user_id\n  FROM orders\n  WHERE total > 100\n  AND status = 'completed'\n)\nAND status = 'active';`,
  },
  cte: {
    label: 'CTE',
    query: `WITH active_orders AS (\n  SELECT user_id, COUNT(*) as order_count, SUM(total) as total_spent\n  FROM orders\n  WHERE status = 'completed'\n  GROUP BY user_id\n)\nSELECT u.name, u.email, ao.order_count, ao.total_spent\nFROM users u\nJOIN active_orders ao ON u.id = ao.user_id\nWHERE ao.total_spent > 500\nORDER BY ao.total_spent DESC;`,
  },
  aggregate: {
    label: 'Aggregate',
    query: `SELECT \n  DATE_TRUNC('month', created_at) as month,\n  COUNT(*) as total_orders,\n  AVG(total) as avg_order,\n  SUM(total) as revenue\nFROM orders\nWHERE status = 'completed'\nAND created_at >= '2024-01-01'\nGROUP BY DATE_TRUNC('month', created_at)\nORDER BY month;`,
  },
}

const NODE_COLORS: Record<string, { border: string; bg: string; text: string; label: string }> = {
  'seq-scan': { border: 'border-red-500', bg: 'bg-red-500/10', text: 'text-red-400', label: 'Seq Scan' },
  'index-scan': { border: 'border-green-500', bg: 'bg-green-500/10', text: 'text-green-400', label: 'Index' },
  'hash-join': { border: 'border-yellow-500', bg: 'bg-yellow-500/10', text: 'text-yellow-400', label: 'Hash Join' },
  'sort': { border: 'border-orange-500', bg: 'bg-orange-500/10', text: 'text-orange-400', label: 'Sort' },
  'nested-loop': { border: 'border-blue-500', bg: 'bg-blue-500/10', text: 'text-blue-400', label: 'Nested Loop' },
  'merge-join': { border: 'border-purple-500', bg: 'bg-purple-500/10', text: 'text-purple-400', label: 'Merge Join' },
  'filter': { border: 'border-cyan-500', bg: 'bg-cyan-500/10', text: 'text-cyan-400', label: 'Filter' },
  'limit': { border: 'border-terminal-green', bg: 'bg-terminal-green/10', text: 'text-terminal-green', label: 'Limit' },
  'aggregate': { border: 'border-purple-500', bg: 'bg-purple-500/10', text: 'text-purple-400', label: 'Aggregate' },
  'hash': { border: 'border-yellow-600', bg: 'bg-yellow-600/10', text: 'text-yellow-300', label: 'Hash' },
  'simple': { border: 'border-terminal-green', bg: 'bg-terminal-green/10', text: 'text-terminal-green', label: 'Simple' },
}

function getNodeStyle(nodeType: string) {
  return NODE_COLORS[nodeType] || NODE_COLORS['simple']
}

function highlightSQL(sql: string): string {
  const keywords = ['SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'OUTER', 'FULL',
    'CROSS', 'ON', 'AS', 'ORDER', 'BY', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET', 'INSERT', 'UPDATE', 'DELETE',
    'INTO', 'VALUES', 'SET', 'CREATE', 'ALTER', 'DROP', 'TABLE', 'INDEX', 'VIEW', 'WITH', 'UNION', 'ALL',
    'DISTINCT', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'NOT', 'NULL', 'IS', 'IN', 'EXISTS', 'BETWEEN',
    'LIKE', 'TRUE', 'FALSE', 'ASC', 'DESC', 'NULLS', 'FIRST', 'LAST', 'FETCH', 'NEXT', 'ROW', 'ROWS',
    'ONLY', 'OVER', 'PARTITION', 'RECURSIVE', 'MATERIALIZED', 'LATERAL', 'NATURAL', 'USING', 'RETURNING',
    'EXPLAIN', 'ANALYZE', 'VERBOSE']
  const functions = ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'CASE', 'NOW', 'DATE', 'UPPER', 'LOWER',
    'TRIM', 'CONCAT', 'SUBSTRING', 'CAST', 'DATE_TRUNC', 'EXTRACT', 'ROUND', 'ABS', 'LENGTH', 'REPLACE']

  let result = sql
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

  result = result.replace(/--.*$/gm, '<span class="sql-comment">$&</span>')
  result = result.replace(/'[^']*'/g, '<span class="sql-string">$&</span>')
  result = result.replace(/\b\d+\.?\d*\b/g, '<span class="sql-number">$&</span>')

  functions.forEach(fn => {
    const re = new RegExp(`\\b${fn}\\s*\\(`, 'gi')
    result = result.replace(re, `<span class="sql-function">${fn}</span>(`)
  })

  keywords.forEach(kw => {
    const re = new RegExp(`\\b(${kw})\\b`, 'gi')
    result = result.replace(re, (match) => {
      if (/<[^>]*>/.test(match)) return match
      return `<span class="sql-keyword">${match}</span>`
    })
  })

  return result
}

function TreeNode({ node, depth, isLast, parentPrefix, expanded, onToggle }: {
  node: PlanNode
  depth: number
  isLast: boolean
  parentPrefix: string
  expanded: Set<string>
  onToggle: (id: string) => void
}) {
  const style = getNodeStyle(node.nodeType)
  const isExpanded = expanded.has(node.id)
  const hasChildren = node.children.length > 0
  const connector = depth === 0 ? '' : isLast ? '└── ' : '├── '
  const childPrefix = depth === 0 ? '' : isLast ? '    ' : '│   '

  return (
    <div className="font-mono text-xs">
      <div
        className={`flex items-start gap-0 cursor-pointer tree-node rounded px-1 py-0.5 group`}
        onClick={() => hasChildren && onToggle(node.id)}
      >
        <span className="tree-connector whitespace-pre select-none flex-shrink-0">
          {parentPrefix}{connector}
        </span>
        <div className={`flex-1 min-w-0 border rounded px-2 py-1 ${style.border} ${style.bg} transition-all`}>
          <div className="flex items-center gap-2 flex-wrap">
            {hasChildren && (
              <span className="text-terminal-green-dark select-none flex-shrink-0">
                {isExpanded ? '[-]' : '[+]'}
              </span>
            )}
            <span className={`font-bold ${style.text}`}>{node.operation}</span>
            {node.detail && (
              <span className="text-gray-400 truncate">{node.detail}</span>
            )}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-0.5 text-terminal-green-dark">
            {node.cost && <span>cost: <span className="text-terminal-green">{node.cost}</span></span>}
            {node.rows && <span>rows: <span className="text-terminal-amber">{node.rows}</span></span>}
            {node.width && <span>width: <span className="text-terminal-blue">{node.width}</span></span>}
            {node.actualTime && <span>actual: <span className="text-terminal-cyan">{node.actualTime}ms</span></span>}
          </div>
          {node.filter && (
            <div className="mt-0.5 text-terminal-orange text-[11px]">⚠ {node.filter}</div>
          )}
        </div>
      </div>
      {hasChildren && isExpanded && (
        <div>
          {node.children.map((child, idx) => (
            <TreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              isLast={idx === node.children.length - 1}
              parentPrefix={parentPrefix + childPrefix}
              expanded={expanded}
              onToggle={onToggle}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function ScoreRing({ score }: { score: number }) {
  const circumference = 2 * Math.PI * 45
  const offset = circumference - (score / 100) * circumference
  const color = score > 70 ? '#00ff41' : score > 40 ? '#ffb000' : '#ff3333'

  return (
    <div className="relative inline-flex items-center justify-center">
      <svg width="100" height="100" viewBox="0 0 100 100">
        <circle
          cx="50" cy="50" r="45"
          fill="none"
          stroke="#30363d"
          strokeWidth="6"
        />
        <circle
          cx="50" cy="50" r="45"
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-1500 ease-out"
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span className="text-2xl font-bold" style={{ color }}>{score}</span>
        <span className="text-[9px] text-gray-500">SCORE</span>
      </div>
    </div>
  )
}

function formatQuery(sql: string): string {
  let formatted = sql.trim()
  const newlines = [
    'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'ORDER BY', 'GROUP BY',
    'HAVING', 'LIMIT', 'OFFSET', 'JOIN', 'LEFT JOIN', 'RIGHT JOIN',
    'INNER JOIN', 'OUTER JOIN', 'CROSS JOIN', 'UNION', 'WITH',
  ]
  newlines.forEach(kw => {
    const re = new RegExp(`\\s+${kw}\\s+`, 'gi')
    formatted = formatted.replace(re, `\n${kw} `)
  })
  formatted = formatted.replace(/,\s*/g, ',\n  ')
  formatted = formatted.replace(/\(\s*SELECT/gi, '(\n  SELECT')
  return formatted
}

export default function Home() {
  const [query, setQuery] = useState(SAMPLE_QUERIES.simple.query)
  const [dbType, setDbType] = useState<DbType>('postgresql')
  const [explainResult, setExplainResult] = useState<{ plan: PlanNode | null; rawOutput: string; executionTime: string; planningTime: string }>({
    plan: null, rawOutput: '', executionTime: '', planningTime: '',
  })
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [loading, setLoading] = useState<'explain' | 'analyze' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [activeTab, setActiveTab] = useState<'tree' | 'raw'>('tree')
  const [analysisTab, setAnalysisTab] = useState<'overview' | 'suggestions' | 'indexes'>('overview')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const toggleNode = useCallback((id: string) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const expandAll = useCallback((node: PlanNode): Set<string> => {
    const ids = new Set<string>()
    const walk = (n: PlanNode) => {
      if (n.children.length > 0) ids.add(n.id)
      n.children.forEach(walk)
    }
    walk(node)
    return ids
  }, [])

  const runExplain = useCallback(async () => {
    if (!query.trim()) {
      setError('Please enter a query')
      return
    }
    setError(null)
    setLoading('explain')
    setAnalysis(null)

    try {
      const res = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, dbType }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Explain failed')
      setExplainResult({
        plan: data.plan,
        rawOutput: data.rawOutput,
        executionTime: data.executionTime,
        planningTime: data.planningTime,
      })
      if (data.plan) {
        setExpanded(expandAll(data.plan))
      }
    } catch (e: any) {
      setError(e.message || 'Failed to analyze query')
    } finally {
      setLoading(null)
    }
  }, [query, dbType, expandAll])

  const runAnalysis = useCallback(async () => {
    if (!explainResult.plan) return
    setLoading('analyze')
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, plan: explainResult.plan, dbType }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Analysis failed')
      setAnalysis(data)
    } catch (e: any) {
      setError(e.message || 'Analysis failed')
    } finally {
      setLoading(null)
    }
  }, [query, explainResult.plan, dbType])

  const loadSample = useCallback((key: string) => {
    const sample = SAMPLE_QUERIES[key]
    if (sample) {
      setQuery(sample.query)
      setExplainResult({ plan: null, rawOutput: '', executionTime: '', planningTime: '' })
      setAnalysis(null)
      setError(null)
    }
  }, [])

  const handleFormat = useCallback(() => {
    setQuery(formatQuery(query))
  }, [query])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault()
        runExplain()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [runExplain])

  return (
    <div className="min-h-screen flex flex-col">
      {/* HEADER */}
      <header className="border-b border-terminal-green-dark px-4 py-3 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <span className="text-terminal-green-dark">$</span>
              <h1 className="text-lg sm:text-xl font-bold crt-glow-strong tracking-wider">SQL Explain</h1>
              <span className="cursor-blink text-terminal-green" />
            </div>
            <span className="hidden sm:inline text-terminal-green-dark text-sm">│</span>
            <span className="hidden sm:inline text-terminal-green-dark text-sm">Query Plan Analyzer</span>
          </div>
          <div className="flex items-center gap-2 text-xs text-terminal-green-dark">
            <span className="inline-block w-2 h-2 rounded-full bg-terminal-green animate-pulse" />
            <span>ready</span>
            <span className="text-gray-600">│</span>
            <span>v1.0.0</span>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-auto p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-4">
        {/* SECTION 1: QUERY INPUT */}
        <section className="terminal-box rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2 border-b border-terminal-green-dark bg-terminal-green/5">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-terminal-green">▸</span>
              <span className="font-semibold">Query Input</span>
              <span className="text-terminal-green-dark">│</span>
              <span className="text-terminal-green-dark text-xs">{dbType.toUpperCase()}</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-terminal-green-dark">
              <span>Ctrl+Enter to explain</span>
            </div>
          </div>

          <div className="p-4 space-y-3">
            {/* DB Selector + Sample Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={dbType}
                onChange={e => setDbType(e.target.value as DbType)}
                className="bg-terminal-bg border border-terminal-green-dark rounded px-3 py-1.5 text-sm text-terminal-green focus:outline-none focus:border-terminal-green"
              >
                <option value="postgresql">PostgreSQL</option>
                <option value="mysql">MySQL</option>
                <option value="sqlite">SQLite</option>
                <option value="sqlserver">SQL Server</option>
              </select>

              <span className="text-terminal-green-dark text-xs">│</span>

              {Object.entries(SAMPLE_QUERIES).map(([key, { label }]) => (
                <button
                  key={key}
                  onClick={() => loadSample(key)}
                  className="terminal-btn px-2.5 py-1 rounded text-xs"
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Textarea */}
            <div className="relative">
              <textarea
                ref={textareaRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Enter your SQL query here..."
                rows={8}
                className="w-full rounded px-4 py-3 text-sm leading-relaxed"
                spellCheck={false}
              />
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-3">
              <button
                onClick={runExplain}
                disabled={loading !== null}
                className="terminal-btn terminal-btn-primary px-5 py-2 rounded font-semibold text-sm flex items-center gap-2"
              >
                {loading === 'explain' ? (
                  <>
                    <span className="inline-block w-3 h-3 border-2 border-terminal-green border-t-transparent rounded-full animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <span>▶</span> Explain Query
                  </>
                )}
              </button>

              <button
                onClick={handleFormat}
                className="terminal-btn px-4 py-2 rounded text-sm"
              >
                ✨ Format Query
              </button>

              {error && (
                <span className="text-terminal-red text-sm">⚠ {error}</span>
              )}
            </div>
          </div>
        </section>

        {/* SECTION 2: EXPLAIN OUTPUT */}
        {explainResult.plan && (
          <section className="terminal-box rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 border-b border-terminal-green-dark bg-terminal-green/5">
              <div className="flex items-center gap-2 text-sm">
                <span className="text-terminal-green">▸</span>
                <span className="font-semibold">Explain Output</span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                {explainResult.planningTime && (
                  <span className="text-terminal-green-dark">Planning: <span className="text-terminal-green">{explainResult.planningTime}</span></span>
                )}
                {explainResult.executionTime && (
                  <span className="text-terminal-green-dark">Execution: <span className="text-terminal-green">{explainResult.executionTime}</span></span>
                )}
                <span className="text-terminal-green-dark">│</span>
                <button
                  onClick={() => setActiveTab('tree')}
                  className={`px-2 py-1 rounded ${activeTab === 'tree' ? 'bg-terminal-green/15 text-terminal-green' : 'text-terminal-green-dark hover:text-terminal-green'}`}
                >
                  Tree View
                </button>
                <button
                  onClick={() => setActiveTab('raw')}
                  className={`px-2 py-1 rounded ${activeTab === 'raw' ? 'bg-terminal-green/15 text-terminal-green' : 'text-terminal-green-dark hover:text-terminal-green'}`}
                >
                  Raw Output
                </button>
              </div>
            </div>

            <div className="p-4">
              {activeTab === 'tree' ? (
                <div className="overflow-x-auto">
                  <div className="flex gap-2 mb-3">
                    <button
                      onClick={() => setExpanded(expandAll(explainResult.plan!))}
                      className="terminal-btn px-2 py-1 rounded text-xs"
                    >
                      Expand All
                    </button>
                    <button
                      onClick={() => setExpanded(new Set())}
                      className="terminal-btn px-2 py-1 rounded text-xs"
                    >
                      Collapse All
                    </button>
                  </div>
                  <TreeNode
                    node={explainResult.plan}
                    depth={0}
                    isLast={true}
                    parentPrefix=""
                    expanded={expanded}
                    onToggle={toggleNode}
                  />
                  {/* Legend */}
                  <div className="mt-4 pt-3 border-t border-terminal-gray flex flex-wrap gap-3">
                    {Object.entries(NODE_COLORS).filter(([k]) => ['seq-scan', 'index-scan', 'hash-join', 'sort', 'nested-loop', 'aggregate'].includes(k)).map(([key, val]) => (
                      <div key={key} className="flex items-center gap-1.5 text-xs">
                        <span className={`inline-block w-3 h-3 rounded-sm border ${val.border} ${val.bg}`} />
                        <span className="text-gray-400">{val.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <pre className="text-xs leading-relaxed overflow-x-auto text-terminal-green-dim">
                  <code dangerouslySetInnerHTML={{ __html: highlightSQL(explainResult.rawOutput) }} />
                </pre>
              )}
            </div>
          </section>
        )}

        {/* SECTION 3: ANALYSIS */}
        {explainResult.plan && (
          <section className="terminal-box rounded-lg overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2 border-b border-terminal-green-dark bg-terminal-green/5">
              <div className="flex items-center gap-2 text-sm">
                <span className="text-terminal-green">▸</span>
                <span className="font-semibold">Performance Analysis</span>
              </div>
              {!analysis && (
                <button
                  onClick={runAnalysis}
                  disabled={loading !== null}
                  className="terminal-btn terminal-btn-primary px-4 py-1.5 rounded text-xs flex items-center gap-2"
                >
                  {loading === 'analyze' ? (
                    <>
                      <span className="inline-block w-3 h-3 border-2 border-terminal-green border-t-transparent rounded-full animate-spin" />
                      Analyzing...
                    </>
                  ) : (
                    <>🧠 Run AI Analysis</>
                  )}
                </button>
              )}
            </div>

            <div className="p-4">
              {analysis ? (
                <div className="space-y-4">
                  {/* Score + Summary */}
                  <div className="flex flex-col sm:flex-row items-start gap-6">
                    <ScoreRing score={analysis.score} />
                    <div className="flex-1 space-y-2">
                      <div className="text-sm text-terminal-green-dim leading-relaxed">
                        {analysis.summary}
                      </div>
                      <div className="flex gap-4 text-xs">
                        <span className="text-terminal-green-dark">
                          Est. Time: <span className="text-terminal-green font-bold">{analysis.estimatedTime}</span>
                        </span>
                        <span className="text-terminal-green-dark">
                          Bottlenecks: <span className="text-terminal-red font-bold">{analysis.bottlenecks.length}</span>
                        </span>
                        <span className="text-terminal-green-dark">
                          Suggestions: <span className="text-terminal-amber font-bold">{analysis.suggestions.length}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Tabs */}
                  <div className="flex gap-1 border-b border-terminal-gray">
                    {(['overview', 'suggestions', 'indexes'] as const).map(tab => (
                      <button
                        key={tab}
                        onClick={() => setAnalysisTab(tab)}
                        className={`px-3 py-1.5 text-xs capitalize transition-colors ${
                          analysisTab === tab
                            ? 'border-b-2 border-terminal-green text-terminal-green'
                            : 'text-terminal-green-dark hover:text-terminal-green'
                        }`}
                      >
                        {tab === 'overview' ? '⚠ Bottlenecks' : tab === 'suggestions' ? '💡 Suggestions' : '📊 Indexes'}
                      </button>
                    ))}
                  </div>

                  {/* Tab Content */}
                  {analysisTab === 'overview' && (
                    <div className="space-y-2">
                      {analysis.bottlenecks.map((b, i) => (
                        <div key={i} className="flex items-start gap-2 text-sm border-l-2 border-terminal-red pl-3 py-1">
                          <span className="text-terminal-red flex-shrink-0">⚠</span>
                          <span className="text-terminal-green-dim">{b}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {analysisTab === 'suggestions' && (
                    <div className="space-y-2">
                      {analysis.suggestions.map((s, i) => (
                        <div key={i} className="flex items-start gap-2 text-sm border-l-2 border-terminal-amber pl-3 py-1">
                          <span className="text-terminal-amber flex-shrink-0">▸</span>
                          <span className="text-terminal-green-dim">{s}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {analysisTab === 'indexes' && (
                    <div className="space-y-2">
                      {analysis.indexRecommendations.map((rec, i) => (
                        <div key={i} className="bg-terminal-bg/50 border border-terminal-gray rounded px-3 py-2">
                          <code className="text-xs text-terminal-cyan">{rec}</code>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-8 text-terminal-green-dark text-sm">
                  {loading === 'analyze' ? (
                    <div className="flex flex-col items-center gap-2">
                      <span className="inline-block w-6 h-6 border-2 border-terminal-green border-t-transparent rounded-full animate-spin" />
                      <span>Analyzing query plan...</span>
                    </div>
                  ) : (
                    <span>Click "Run AI Analysis" to get performance insights</span>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Empty state */}
        {!explainResult.plan && !loading && (
          <div className="flex-1 flex items-center justify-center py-16">
            <div className="text-center space-y-4">
              <div className="text-4xl crt-glow-strong">⚡</div>
              <div className="text-terminal-green-dark text-sm">
                Enter a SQL query above and click <span className="text-terminal-green">▶ Explain Query</span> to analyze
              </div>
              <div className="text-terminal-green-dark text-xs">
                Or try one of the sample queries to get started
              </div>
            </div>
          </div>
        )}
      </main>

      {/* FOOTER */}
      <footer className="border-t border-terminal-green-dark px-4 py-2 text-center text-xs text-terminal-green-dark">
        SQL Explain — Query Plan Analyzer — Built with Next.js
      </footer>
    </div>
  )
}
