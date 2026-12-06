'use client';

import { useEffect, useState } from 'react';
import { companiesApi } from '@/lib/api';
import { Select } from '@/components/ui/select';
import type { Company } from '@/types';

export function LuckyDrawCompanyPicker({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (companyId: number | null) => void;
}) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await companiesApi.list({ page_size: 200 });
        const rows = Array.isArray(response?.results) ? response.results : [];
        if (!cancelled) setCompanies(rows);
      } catch {
        if (!cancelled) setCompanies([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="rounded-xl border border-gray-200 bg-white px-5 py-4 dark:border-gray-700 dark:bg-gray-800">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Company</p>
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            Each company runs its own weekly and monthly draw.
          </p>
        </div>
        <div className="w-full sm:w-72">
          <Select
            value={value == null ? '' : String(value)}
            onChange={(next) => onChange(next ? Number(next) : null)}
            options={[
              { value: '', label: 'Select a company…' },
              ...companies.map((company) => ({
                value: String(company.id),
                label: company.project_name || company.username,
              })),
            ]}
            placeholder="Select a company…"
            isLoading={isLoading}
          />
        </div>
      </div>
    </div>
  );
}
