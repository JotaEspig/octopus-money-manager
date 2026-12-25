import type { Metadata } from 'next'
import { AppShell } from '@/components/app-shell'
import { DataProvider } from '@/components/data-provider'

export const metadata: Metadata = { title: 'Finanças · Octopus' }

export default function FinanceLayout({ children }: { children: React.ReactNode }) {
  return (
    <DataProvider>
      <AppShell>{children}</AppShell>
    </DataProvider>
  )
}
