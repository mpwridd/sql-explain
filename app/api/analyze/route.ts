import { NextRequest, NextResponse } from 'next/server'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { query, plan, dbType } = body

    if (!query || !plan) {
      return NextResponse.json({ error: 'Missing query or plan' }, { status: 400 })
    }

    const apiKey = process.env.OPENAI_API_KEY
    const apiBase = process.env.OPENAI_API_BASE || 'https://api.openai.com/v1'
    const model = process.env.OPENAI_MODEL || 'mimo-v2.5-pro'

    if (apiKey) {
      try {
        const response = await fetch(`${apiBase}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              {
                role: 'system',
                content: `You are a database performance expert. Analyze SQL query plans and provide optimization advice.
Return JSON with these fields:
- score: number 1-100 (performance score)
- estimatedTime: string (estimated execution time)
- bottlenecks: string[] (identified bottlenecks)
- suggestions: string[] (optimization suggestions)
- indexRecommendations: string[] (CREATE INDEX statements)
- summary: string (overall analysis summary)
Return ONLY valid JSON, no markdown.`
              },
              {
                role: 'user',
                content: `Database: ${dbType}\nSQL Query:\n${query}\n\nEXPLAIN Plan:\n${JSON.stringify(plan, null, 2)}`
              }
            ],
            temperature: 0.3,
            max_tokens: 2000,
          }),
        })

        if (response.ok) {
          const data = await response.json()
          const content = data.choices?.[0]?.message?.content
          if (content) {
            try {
              const parsed = JSON.parse(content)
              return NextResponse.json(parsed)
            } catch {
              // Fall through to simulated analysis
            }
          }
        }
      } catch {
        // Fall through to simulated analysis
      }
    }

    // Simulated analysis when no API key is available
    const analysis = generateSimulatedAnalysis(query, plan, dbType)
    return NextResponse.json(analysis)
  } catch (error) {
    return NextResponse.json({ error: 'Analysis failed' }, { status: 500 })
  }
}

function generateSimulatedAnalysis(query: string, plan: any, dbType: string) {
  const upper = query.toUpperCase()
  const hasSeqScan = JSON.stringify(plan).includes('Seq Scan') || JSON.stringify(plan).includes('seq-scan')
  const hasJoin = /\bJOIN\b/i.test(query)
  const hasSubquery = /\(\s*SELECT\b/i.test(query)
  const hasOrder = /\bORDER\s+BY\b/i.test(query)
  const hasGroup = /\bGROUP\s+BY\b/i.test(query)
  const hasWildcard = /\bSELECT\s+\*/i.test(query)

  let score = 85
  const bottlenecks: string[] = []
  const suggestions: string[] = []
  const indexRecs: string[] = []

  if (hasSeqScan) {
    score -= 25
    bottlenecks.push('Sequential table scan detected — full table read without index')
    const tableMatch = query.match(/FROM\s+(\w+)/i)
    const table = tableMatch ? tableMatch[1] : 'table'
    indexRecs.push(`CREATE INDEX idx_${table}_id ON ${table} (id);`)
    suggestions.push(`Consider adding an index on the column used in WHERE/JOIN conditions`)
  }

  if (hasWildcard) {
    score -= 10
    bottlenecks.push('SELECT * retrieves all columns — unnecessary I/O')
    suggestions.push('Select only the columns you need instead of using SELECT *')
  }

  if (hasSubquery) {
    score -= 15
    bottlenecks.push('Correlated subquery may execute once per row of the outer query')
    suggestions.push('Consider rewriting the subquery as a JOIN or CTE for better performance')
    suggestions.push('Use EXISTS instead of IN for semi-joins')
  }

  if (hasJoin && !hasSubquery) {
    score -= 5
    suggestions.push('Ensure JOIN columns are indexed on both tables')
    const joinTables = query.match(/JOIN\s+(\w+)/gi)
    if (joinTables) {
      joinTables.forEach(j => {
        const t = j.replace(/JOIN\s+/i, '')
        indexRecs.push(`CREATE INDEX idx_${t}_fk ON ${t} (id);`)
      })
    }
  }

  if (hasOrder) {
    score -= 5
    suggestions.push('Consider a covering index that includes the ORDER BY column')
  }

  if (hasGroup) {
    score -= 5
    suggestions.push('Ensure the GROUP BY column is indexed for efficient grouping')
    suggestions.push('Consider materialized views for frequently aggregated data')
  }

  if (!bottlenecks.length) {
    bottlenecks.push('No major bottlenecks detected')
  }

  score = Math.max(15, Math.min(98, score))

  return {
    score,
    estimatedTime: score > 70 ? '< 10ms' : score > 40 ? '10-100ms' : '100ms-1s',
    bottlenecks,
    suggestions: suggestions.length ? suggestions : [
      'Query appears well-structured',
      'Ensure statistics are up to date with ANALYZE',
      'Monitor query performance over time',
    ],
    indexRecommendations: indexRecs.length ? indexRecs : [
      '-- No additional indexes recommended',
      '-- Current query plan looks efficient',
    ],
    summary: score > 70
      ? 'This query has a reasonable execution plan. Minor optimizations may be possible but performance should be acceptable for most workloads.'
      : score > 40
      ? 'This query has some performance concerns. The identified bottlenecks and index recommendations should be addressed to improve performance significantly.'
      : 'This query has critical performance issues. Sequential scans and missing indexes will cause significant slowdowns as data grows. Implement the recommended indexes and query rewrites urgently.',
  }
}
