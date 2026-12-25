"use client";

import { ApiError, isAccessRefused } from "@/lib/api/client";
import { useState, useEffect } from "react";
import { useSession } from "next-auth/react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { PRDetail } from "@/components/pr/PRDetail";
import { projectApi, type Project } from "@/lib/api/projects";

export default function PullRequestDetailPage() {
  const { data: session, status } = useSession();
  const params = useParams();
  const projectId = params.id as string;
  const prNumber = parseInt(params.prNumber as string, 10);

  // What loaded, and for whom. A refreshed session gives the same reader a new
  // token and must not unmount the review they are writing; a different reader,
  // or none, starts over from the first render.
  const accessToken = session?.accessToken;
  const reader = accessToken ? session.user?.id ?? "signed-in" : "anonymous";
  const scope = `${reader} ${projectId}`;
  const [loaded, setLoaded] = useState<{ scope: string; project: Project | null; error: string | null } | null>(null);
  const current = loaded?.scope === scope ? loaded : null;
  const project = current?.project;

  useEffect(() => {
    if (status === "loading" || !projectId) return;
    let superseded = false;

    const fetchProject = async () => {
      try {
        const data = await projectApi.get(projectId, accessToken);
        if (!superseded) setLoaded({ scope, project: data, error: null });
      } catch (err) {
        if (superseded) return;
        let message: string;
        if (err instanceof ApiError && err.status === 403) {
          message = "You don't have access to this project";
        } else if (err instanceof ApiError && err.status === 404) {
          message = "Project not found";
        } else {
          message = err instanceof Error ? err.message : "Failed to load project";
        }
        // A passing failure leaves the page alone; a refusal clears it.
        setLoaded((previous) => (
          previous?.scope === scope && previous.project && !isAccessRefused(err)
            ? previous
            : { scope, project: null, error: message }
        ));
      }
    };

    void fetchProject();
    return () => { superseded = true; };
  }, [projectId, accessToken, scope, status]);

  if (!current || status === "loading") {
    return (
      <>
        <Header />
        <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900">
          <div className="flex h-[calc(100vh-4rem)] items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
          </div>
        </main>
      </>
    );
  }

  if (!project) {
    return (
      <>
        <Header />
        <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900">
          <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
            <Link
              href="/"
              className="mb-6 inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to projects
            </Link>

            <div className="rounded-lg border border-red-200 bg-red-50 p-8 text-center dark:border-red-900/50 dark:bg-red-900/20">
              <h2 className="text-xl font-semibold text-red-700 dark:text-red-400">
                {current.error || "Project not found"}
              </h2>
              <Link href="/" className="mt-4 inline-block">
                <Button variant="outline">Back to Projects</Button>
              </Link>
            </div>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Header />
      <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900">
        <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
          {/* Breadcrumb */}
          <div className="mb-6 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            <Link
              href={`/projects/${projectId}/pull-requests`}
              className="flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200"
            >
              <ArrowLeft className="h-4 w-4" />
              Pull Requests
            </Link>
          </div>

          {/* PR Detail */}
          <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-800">
            <PRDetail
              projectId={projectId}
              prNumber={prNumber}
              accessToken={accessToken}
              userRole={project.user_role}
              currentUserId={session?.user?.id}
            />
          </div>
        </div>
      </main>
    </>
  );
}
