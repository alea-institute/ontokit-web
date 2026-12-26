import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  translationsApi,
  type TranslationConfigUpdate,
} from "@/lib/api/translations";
import { keepThroughTokenRefresh } from "@/lib/query/tokenRefresh";

export const translationQueryKeys = {
  config: (projectId: string) => ["translation-config", projectId] as const,
  palette: ["translation-palette"] as const,
  entityState: (projectId: string, entityIri: string | null, branch: string) =>
    ["translation-entity-state", projectId, entityIri, branch] as const,
  coverage: (projectId: string, branch: string) =>
    ["translation-coverage", projectId, branch] as const,
  backfillStatus: (projectId: string, branch: string) =>
    ["translation-backfill-status", projectId, branch] as const,
};

export function useTranslationConfig(projectId: string, accessToken?: string) {
  const queryClient = useQueryClient();
  const configQuery = useQuery({
    queryKey: [...translationQueryKeys.config(projectId), accessToken ?? null],
    placeholderData: keepThroughTokenRefresh([...translationQueryKeys.config(projectId), accessToken ?? null], accessToken),
    queryFn: () => translationsApi.getConfig(projectId, accessToken!),
    enabled: !!projectId && !!accessToken,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const paletteQuery = useQuery({
    queryKey: translationQueryKeys.palette,
    queryFn: translationsApi.getPalette,
    enabled: !!projectId && !!accessToken,
    staleTime: 60 * 60_000,
    retry: false,
  });
  const updateMutation = useMutation({
    mutationFn: (config: TranslationConfigUpdate) =>
      translationsApi.updateConfig(projectId, config, accessToken!),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: translationQueryKeys.config(projectId),
      }),
  });

  return {
    config: configQuery.data,
    palette: paletteQuery.data ?? [],
    isLoading: configQuery.isLoading || paletteQuery.isLoading,
    error: configQuery.error || paletteQuery.error,
    updateConfig: updateMutation.mutateAsync,
    isUpdating: updateMutation.isPending,
    updateError: updateMutation.error,
  };
}
