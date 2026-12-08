import { createTrustLayerApiClient } from '@trustlayer/api-client';
import type { Modality } from '@trustlayer/shared-types';
import {
  renderInvestigationWorkspaceHtml,
  type WorkspaceViewState,
} from '../views/renderInvestigationWorkspace.js';

export function mountTrustLayerApp(
  rootElement: HTMLElement,
  apiBaseUrl: string,
  getAccessToken: () => string | null | Promise<string | null>,
) {
  const client = createTrustLayerApiClient({
    baseUrl: apiBaseUrl,
    getAccessToken,
  });

  const state: WorkspaceViewState = {
    investigations: [],
    selectedInvestigation: null,
    evidenceItems: [],
    findings: [],
    entities: [],
    relationships: [],
    assessment: null,
  };

  function render() {
    rootElement.innerHTML = renderInvestigationWorkspaceHtml(state);
    bindEvents();
  }

  async function runSafely(action: () => Promise<void>) {
    try {
      await action();
    } catch (err) {
      state.statusMessage =
        err instanceof Error ? err.message : 'Request failed';
      render();
    }
  }

  async function refreshSelected(investigationId: string) {
    const [
      { investigation },
      { evidenceItems, findings, assessment },
      graph,
    ] = await Promise.all([
      client.getInvestigation(investigationId),
      client.getFindings(investigationId),
      client.getInvestigationGraph(investigationId),
    ]);
    state.selectedInvestigation = investigation;
    state.evidenceItems = evidenceItems;
    state.findings = findings;
    state.entities = graph.entities;
    state.relationships = graph.relationships;
    state.assessment = assessment;
  }

  async function reloadAll() {
    const { investigations } = await client.listInvestigations();
    state.investigations = investigations;
    if (state.selectedInvestigation) {
      await refreshSelected(state.selectedInvestigation.id);
    } else if (investigations[0]) {
      await refreshSelected(investigations[0].id);
    }
    render();
  }

  function bindEvents() {
    const createForm = rootElement.querySelector<HTMLFormElement>(
      'form[data-form="create-investigation"]',
    );
    createForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      void runSafely(async () => {
        const formData = new FormData(createForm);
        const title = String(formData.get('title') ?? '').trim();
        const description = String(formData.get('description') ?? '').trim();
        if (!title) return;

        const { investigation } = await client.createInvestigation({
          title,
          ...(description ? { description } : {}),
          externalInferenceConsent: {
            allowExternalInference: false,
            allowThirdPartyProviders: false,
            allowDerivedArtifactRetention: false,
          },
        });
        state.selectedInvestigation = investigation;
        state.statusMessage = `Created ${investigation.caseCode}`;
        await reloadAll();
      });
    });

    rootElement
      .querySelectorAll<HTMLButtonElement>(
        'button[data-action="select-investigation"]',
      )
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset['id'];
          if (!id) return;
          void runSafely(async () => {
            await refreshSelected(id);
            render();
          });
        });
      });

    const uploadForm = rootElement.querySelector<HTMLFormElement>(
      'form[data-form="upload-evidence"]',
    );
    uploadForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      void runSafely(async () => {
        if (!state.selectedInvestigation) return;
        const formData = new FormData(uploadForm);
        const modality = String(formData.get('modality') ?? 'image') as Modality;
        const fileInput = uploadForm.querySelector<HTMLInputElement>(
          'input[name="file"]',
        );
        const file = fileInput?.files?.[0];
        if (!file) return;

        const uploadMeta = await client.requestUploadUrl({
          investigationId: state.selectedInvestigation.id,
          modality,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          byteSize: file.size,
        });

        const uploadRes = await fetch(uploadMeta.signedUploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        });
        if (!uploadRes.ok) {
          throw new Error(`Signed upload failed (${uploadRes.status})`);
        }

        await client.completeUpload(uploadMeta.evidenceId, {
          investigationId: state.selectedInvestigation.id,
          storageKey: uploadMeta.storageKey,
          byteSize: file.size,
        });

        state.statusMessage = `Uploaded ${file.name}`;
        await refreshSelected(state.selectedInvestigation.id);
        render();
      });
    });

    const analyzeBtn = rootElement.querySelector<HTMLButtonElement>(
      'button[data-action="trigger-analysis"]',
    );
    analyzeBtn?.addEventListener('click', () => {
      void runSafely(async () => {
        if (!state.selectedInvestigation) return;
        await client.triggerAnalysis(state.selectedInvestigation.id);
        state.statusMessage = 'Analysis completed';
        await refreshSelected(state.selectedInvestigation.id);
        render();
      });
    });

    const correlateBtn = rootElement.querySelector<HTMLButtonElement>(
      'button[data-action="trigger-correlation"]',
    );
    correlateBtn?.addEventListener('click', () => {
      void runSafely(async () => {
        if (!state.selectedInvestigation) return;
        await client.correlateInvestigation(state.selectedInvestigation.id);
        state.statusMessage = 'Correlation updated';
        await refreshSelected(state.selectedInvestigation.id);
        render();
      });
    });

    rootElement
      .querySelectorAll<HTMLButtonElement>('button[data-action="export-report"]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          void runSafely(async () => {
            if (!state.selectedInvestigation) return;
            const format = btn.dataset['format'] === 'pdf' ? 'pdf' : 'json';
            const { report } = await client.generateReport(
              state.selectedInvestigation.id,
              format,
            );
            const blob = await client.downloadReport(report.id);
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `trustlayer-${state.selectedInvestigation.caseCode}.${format}`;
            anchor.click();
            URL.revokeObjectURL(url);
            state.statusMessage = `Exported ${format.toUpperCase()} report`;
            render();
          });
        });
      });
  }

  void runSafely(reloadAll);
  return { reloadAll };
}
