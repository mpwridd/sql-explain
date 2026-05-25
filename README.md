# SQL Explain - Query Plan Analyzer

A terminal-green SQL query plan visualizer and analyzer built with Next.js.

## Features

- **Multi-Database Support**: PostgreSQL, MySQL, SQLite, SQL Server
- **Visual Plan Tree**: Interactive tree visualization of query execution plans
- **Color-Coded Nodes**: Seq Scan (red), Index Scan (green), Hash Join (yellow), Sort (orange), Nested Loop (blue)
- **AI-Powered Analysis**: Performance insights and optimization suggestions
- **Performance Scoring**: 1-100 score with detailed breakdown
- **Index Recommendations**: Smart index suggestions based on query patterns
- **Terminal Aesthetics**: CRT glow, scan-line effects, monospace everything
- **Keyboard Shortcuts**: Ctrl+Enter to run explain

## Getting Started

```bash
npm install
npm run dev
```

Open http://localhost:3000

## Tech Stack

- Next.js 14 (App Router)
- Tailwind CSS 3
- TypeScript
- JetBrains Mono font

## License

MIT
