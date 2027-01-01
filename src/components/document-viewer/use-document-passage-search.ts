"use client";

import { useEffect, useState } from "react";

import {
  checkSearchTextPatientDetail,
  SearchHeldBack,
} from "@/components/clinical-dashboard/search-patient-detail-guard";
import { ApiClientError, parseApiErrorResponse } from "@/lib/api-client-error";
import { parseApiSuccessResponse } from "@/lib/api-success-response";
import { documentSearchResponseSchema } from "@/lib/document-client-contracts";
import { TERMS_ACCEPTED_EVENT } from "@/lib/terms-acceptance";
import type { DocumentSearchResult } from "@/components/document-viewer/types";

export function useDocumentPassageSearchEffect(args: {
  authorizationHeader: Record<string, string> | undefined;
  canViewSourceDocuments: boolean;
  clientDemoMode: boolean;
  clinicalToolAccess: string;
  documentId: string;
  isAuthEpochCurrent: (epoch: number) => boolean;
  markSessionExpired: () => void;
  originalsLocked: boolean;
  registerAuthRequest: (controller: AbortController) => { epoch: number; release: () => void };
  sourceSearch: string;
  setDocumentSearchState: (state: { query: string; results: DocumentSearchResult[] }) => void;
  setSearchingDocument: (searching: boolean) => void;
  setDocumentSearchError: (error: string | null) => void;
  setDocumentSearchDeclarationRequired: (required: boolean) => void;
}) {
  const {
    authorizationHeader,
    canViewSourceDocuments,
    clientDemoMode,
    clinicalToolAccess,
    documentId,
    isAuthEpochCurrent,
    markSessionExpired,
    originalsLocked,
    registerAuthRequest,
    sourceSearch,
    setDocumentSearchState,
    setSearchingDocument,
    setDocumentSearchError,
    setDocumentSearchDeclarationRequired,
  } = args;

  const [termsRetryNonce, setTermsRetryNonce] = useState(0);

  useEffect(() => {
    const retryAfterTerms = () => setTermsRetryNonce((current) => current + 1);
    window.addEventListener(TERMS_ACCEPTED_EVENT, retryAfterTerms);
    return () => window.removeEventListener(TERMS_ACCEPTED_EVENT, retryAfterTerms);
  }, []);

  useEffect(() => {
    const query = sourceSearch.replace(/\s+/g, " ").trim();
    if (!canViewSourceDocuments || originalsLocked || query.length < 2) {
      const reset = window.setTimeout(() => {
        setDocumentSearchState({ query: "", results: [] });
        setSearchingDocument(false);
        setDocumentSearchError(null);
        setDocumentSearchDeclarationRequired(false);
      }, 0);
      return () => window.clearTimeout(reset);
    }

    const controller = new AbortController();
    const authRequest = registerAuthRequest(controller);
    const timeout = window.setTimeout(() => {
      setSearchingDocument(true);
      setDocumentSearchError(null);
      setDocumentSearchDeclarationRequired(false);
      // Typed text is checked for patient details before it leaves the page (privacy audit CA-02).
      // A held-back search shows the held-back sentence through the error line below.
      checkSearchTextPatientDetail(query)
        .then((refusal) => {
          if (refusal) throw new SearchHeldBack(refusal);
          return fetch(`/api/documents/${documentId}/search?q=${encodeURIComponent(query)}&limit=30`, {
            signal: controller.signal,
            headers: clientDemoMode ? undefined : authorizationHeader,
          });
        })
        .then(async (response) => {
          if (response.status === 401) markSessionExpired();
          if (!response.ok) throw await parseApiErrorResponse(response);
          return parseApiSuccessResponse(
            response,
            documentSearchResponseSchema,
            "Document search returned an invalid response.",
          );
        })
        .then((payload) => {
          if (controller.signal.aborted || !isAuthEpochCurrent(authRequest.epoch)) return;
          const responseQuery = typeof payload.query === "string" ? payload.query.trim() : query;
          if (responseQuery !== query) {
            setDocumentSearchState({ query, results: [] });
            setDocumentSearchError("Document search returned an outdated response. Retry the search.");
            setDocumentSearchDeclarationRequired(false);
            return;
          }
          setDocumentSearchState({ query, results: payload.results });
          setDocumentSearchError(null);
          setDocumentSearchDeclarationRequired(false);
        })
        .catch((error) => {
          if (controller.signal.aborted || !isAuthEpochCurrent(authRequest.epoch)) return;
          const declarationRequired = error instanceof ApiClientError && error.code === "terms_acceptance_required";
          setDocumentSearchState({ query, results: [] });
          setDocumentSearchDeclarationRequired(declarationRequired);
          setDocumentSearchError(
            declarationRequired
              ? "Searching inside this document needs your health professional declaration. Accept the Terms when asked, then try again."
              : error instanceof Error
                ? error.message
                : "Document search could not be loaded.",
          );
        })
        .finally(() => {
          authRequest.release();
          if (!controller.signal.aborted) setSearchingDocument(false);
        });
    }, 220);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      authRequest.release();
    };
  }, [
    authorizationHeader,
    canViewSourceDocuments,
    clientDemoMode,
    clinicalToolAccess,
    documentId,
    isAuthEpochCurrent,
    markSessionExpired,
    originalsLocked,
    registerAuthRequest,
    setDocumentSearchDeclarationRequired,
    setDocumentSearchError,
    setDocumentSearchState,
    setSearchingDocument,
    sourceSearch,
    termsRetryNonce,
  ]);
}
