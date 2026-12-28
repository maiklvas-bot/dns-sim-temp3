import { useQuery } from "@tanstack/react-query";
import type { StaffRole } from "@shared/staff-access";
import { getQueryFn } from "@/lib/queryClient";

interface StaffAccountRow {
  id: number;
  username: string;
  displayName: string;
  isActive: boolean;
  role: StaffRole;
}

interface StaffListResponse {
  admins: StaffAccountRow[];
  evaluators: StaffAccountRow[];
}

/** Учётные записи сотрудников и сводка по ним: один расчёт на оба вида. */
export function useStaffAccounts() {
  const staffListQuery = useQuery<StaffListResponse>({
    queryKey: ["/api/admin/staff"],
    queryFn: getQueryFn<StaffListResponse>({ on401: "returnNull" }),
  });

  const accounts = [
    ...(staffListQuery.data?.admins || []),
    ...(staffListQuery.data?.evaluators || []),
  ];

  const adminCount = staffListQuery.data?.admins.length || 0;
  const evaluatorCount = staffListQuery.data?.evaluators.length || 0;
  const disabledCount = accounts.filter((account) => !account.isActive).length;

  return { staffListQuery, accounts, adminCount, evaluatorCount, disabledCount };
}

export type StaffAccounts = ReturnType<typeof useStaffAccounts>;
