"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type {
  LegalEntitySummary,
  Organisation,
} from "@/lib/api/types";
import { useAuth } from "./auth-provider";

const ORG_KEY = "lf.org";
const ENTITY_KEY = "lf.entity";

interface OrgContextValue {
  organisation: Organisation | null;
  entity: LegalEntitySummary | null;
  organisations: Organisation[];
  entities: LegalEntitySummary[];
  currency: string;
  ready: boolean;
  setOrganisation: (id: string) => void;
  setEntity: (id: string) => void;
  can: (permission: string) => boolean;
  canAny: (...permissions: string[]) => boolean;
}

const OrgContext = createContext<OrgContextValue | null>(null);

export function OrgProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const organisations = useMemo(() => me?.organisations ?? [], [me]);

  const [orgId, setOrgId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return localStorage.getItem(ORG_KEY);
  });
  const [entityId, setEntityId] = useState<string | null>(null);

  // Restore the last organisation, falling back to the first membership.
  useEffect(() => {
    if (!organisations.length) {
      setOrgId(null);
      setEntityId(null);
      return;
    }
    setOrgId((current) => {
      if (current && organisations.some((o) => o.id === current)) return current;
      const stored =
        typeof window !== "undefined" ? localStorage.getItem(ORG_KEY) : null;
      const match = organisations.find((o) => o.id === stored);
      return match?.id ?? organisations[0].id;
    });
  }, [organisations]);

  const organisation =
    organisations.find((o) => o.id === orgId) ?? organisations[0] ?? null;
  const entities = useMemo(
    () => organisation?.legalEntities ?? [],
    [organisation],
  );

  // Keep the active company valid for the active organisation.
  useEffect(() => {
    if (!organisation) {
      setEntityId(null);
      return;
    }
    setEntityId((current) => {
      if (current && entities.some((e) => e.id === current)) return current;
      const stored =
        typeof window !== "undefined"
          ? localStorage.getItem(`${ENTITY_KEY}.${organisation.id}`)
          : null;
      const match = entities.find((e) => e.id === stored);
      if (match) return match.id;
      const preferred = entities.find((e) => e.isDefault) ?? entities[0];
      return preferred?.id ?? null;
    });
  }, [organisation, entities]);

  useEffect(() => {
    if (orgId && typeof window !== "undefined") {
      localStorage.setItem(ORG_KEY, orgId);
    }
  }, [orgId]);

  useEffect(() => {
    if (orgId && entityId && typeof window !== "undefined") {
      localStorage.setItem(`${ENTITY_KEY}.${orgId}`, entityId);
    }
  }, [orgId, entityId]);

  const setOrganisation = (id: string) => {
    setOrgId(id);
    setEntityId(null);
  };

  const setEntity = (id: string) => {
    setEntityId(id);
  };

  const can = (permission: string) =>
    organisation?.permissions.includes(permission) ?? false;

  const canAny = (...permissions: string[]) =>
    permissions.some((p) => organisation?.permissions.includes(p));

  const entity =
    entities.find((e) => e.id === entityId) ??
    entities.find((e) => e.isDefault) ??
    entities[0] ??
    null;

  const value: OrgContextValue = {
    organisation,
    entity,
    organisations,
    entities,
    currency: entity?.baseCurrency ?? organisation?.baseCurrency ?? "GHS",
    ready: Boolean(organisation && entity),
    setOrganisation,
    setEntity,
    can,
    canAny,
  };

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrg(): OrgContextValue {
  const context = useContext(OrgContext);
  if (!context) throw new Error("useOrg must be used inside <OrgProvider>");
  return context;
}
