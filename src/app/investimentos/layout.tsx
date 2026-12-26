import type { Metadata } from 'next'
import { InvestmentsShell } from '@/investments/components/investments-shell'

export const metadata: Metadata = { title: 'Investimentos · Octopus' }

export default function InvestmentsLayout({ children }: { children: React.ReactNode }) {
  return <InvestmentsShell>{children}</InvestmentsShell>
}
