import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { llmApi, type LLMConfigUpdate, type LLMConfigResponse } from "@/lib/api/llm";
import { keepThroughTokenRefresh } from "@/lib/query/tokenRefresh";

export function useLLMConfig(projectId: string, accessToken?: string) {
  const queryClient = useQueryClient();

  const configQuery = useQuery({
    queryKey: ["llm-config", projectId, accessToken ?? null],
    placeholderData: keepThroughTokenRefresh(["llm-config", projectId, accessToken ?? null], accessToken),
    queryFn: () => llmApi.getConfig(projectId, accessToken!),
    enabled: !!accessToken && !!projectId,
    staleTime: 5 * 60_000, // 5 min — config changes rarely
    retry: false, // An unconfigured project intentionally returns 404.
  });

  const modelsQuery = useQuery({
    queryKey: ["llm-known-models"],
    queryFn: llmApi.getKnownModels,
    staleTime: 60 * 60_000,
    retry: false,
  });

  const updateMutation = useMutation({
    mutationFn: (config: LLMConfigUpdate) =>
      llmApi.updateConfig(projectId, config, accessToken!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["llm-config", projectId] });
      queryClient.invalidateQueries({ queryKey: ["llm-status", projectId] });
    },
  });

  const testConnectionMutation = useMutation({
    mutationFn: (byoKey?: string) =>
      llmApi.testConnection(projectId, accessToken!, byoKey),
  });

  return {
    config: configQuery.data as LLMConfigResponse | undefined,
    knownModels: modelsQuery.data ?? [],
    isLoading: configQuery.isLoading,
    isModelsLoading: modelsQuery.isLoading,
    modelsError: modelsQuery.error,
    isFetching: configQuery.isFetching,
    error: configQuery.error,
    refetch: configQuery.refetch,
    updateConfig: updateMutation.mutateAsync,
    isUpdating: updateMutation.isPending,
    updateError: updateMutation.error,
    testConnection: testConnectionMutation.mutateAsync,
    isTesting: testConnectionMutation.isPending,
    testResult: testConnectionMutation.data,
  };
}
