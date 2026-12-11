import type { ToolApproval, ToolEffect } from "./tools-schema";
import { asSchema, type ToolSet } from "ai";

import type {
  ProjectPermissionOperation,
  ProjectPermissionScope,
} from "../security/project-permission-broker";

export interface HostToolProjectPermissionResolution {
  readonly scope: ProjectPermissionScope;
  readonly affectedPaths: readonly string[];
  readonly affectedCount: number;
}

export interface HostToolProjectPermission {
  readonly operation: ProjectPermissionOperation;
  readonly sessionEligible: boolean;
  /** Pure preflight over already schema-validated input and canonical
   * ProjectFiles. Undefined means the operation is empty or would already
   * fail, so the implementation returns its normal tool result without a
   * meaningless permission prompt. */
  readonly resolve: (
    input: unknown,
    files: Readonly<Record<string, string>>,
  ) =>
    | HostToolProjectPermissionResolution
    | undefined
    | Promise<HostToolProjectPermissionResolution | undefined>;
}

export interface HostToolPresentation {
  readonly name: Readonly<{ en: string; zh: string }>;
  readonly iconKey: string;
  readonly summarizeArguments: (args: unknown) => string;
}

export interface HostToolRecord {
  readonly name: string;
  readonly definition?: ToolSet[string];
  readonly source: "project";
  readonly effects: readonly ToolEffect[];
  readonly approval: ToolApproval;
  readonly presentation: HostToolPresentation;
  readonly projectPermission?: HostToolProjectPermission;
}

export interface HostToolDispatchCall {
  readonly name: string;
  readonly input: unknown;
  readonly callId?: string;
}

export type HostToolDispatchStage =
  "authority" | "schema" | "guard" | "approval" | "implementation" | "state";

export class HostToolDispatchError extends Error {
  constructor(
    readonly stage: HostToolDispatchStage,
    message: string,
  ) {
    super(message);
    this.name = "HostToolDispatchError";
  }
}

export interface HostToolRunAuthority {
  readonly records: ReadonlyMap<string, HostToolRecord>;
  readonly names: ReadonlySet<string>;
  has(name: string): boolean;
  get(name: string): HostToolRecord | undefined;
  validate(
    name: string,
    input: unknown,
  ): Promise<
    { success: true; value: unknown } | { success: false; error: Error }
  >;
}

export interface HostToolRun {
  readonly modelTools: ToolSet;
  readonly authority: HostToolRunAuthority;
  dispatch(call: HostToolDispatchCall): Promise<unknown>;
}

export interface HostToolOpenRunOptions {
  readonly hostDispatcher?: (
    call: HostToolDispatchCall,
    record: HostToolRecord,
  ) => unknown | Promise<unknown>;
  readonly guard?: (
    call: HostToolDispatchCall,
    record: HostToolRecord,
  ) => string | void | Promise<string | void>;
  readonly requestApproval?: (
    call: HostToolDispatchCall,
    record: HostToolRecord,
  ) => string | void | Promise<string | void>;
  readonly validateState?: (
    result: unknown,
    call: HostToolDispatchCall,
    record: HostToolRecord,
  ) => string | void | Promise<string | void>;
  readonly audit?: (call: HostToolDispatchCall, record: HostToolRecord) => void;
}

function readonlyMap<K, V>(source: Map<K, V>): ReadonlyMap<K, V> {
  return Object.freeze({
    get: source.get.bind(source),
    has: source.has.bind(source),
    entries: source.entries.bind(source),
    keys: source.keys.bind(source),
    values: source.values.bind(source),
    forEach: source.forEach.bind(source),
    get size() {
      return source.size;
    },
    [Symbol.iterator]: source[Symbol.iterator].bind(source),
  }) as ReadonlyMap<K, V>;
}

function readonlySet<T>(source: Set<T>): ReadonlySet<T> {
  return Object.freeze({
    has: source.has.bind(source),
    entries: source.entries.bind(source),
    keys: source.keys.bind(source),
    values: source.values.bind(source),
    forEach: source.forEach.bind(source),
    get size() {
      return source.size;
    },
    [Symbol.iterator]: source[Symbol.iterator].bind(source),
  }) as ReadonlySet<T>;
}

function freezeRecord(record: HostToolRecord): HostToolRecord {
  return Object.freeze({
    ...record,
    effects: Object.freeze([...record.effects]),
    presentation: Object.freeze({
      ...record.presentation,
      name: Object.freeze({ ...record.presentation.name }),
    }),
    projectPermission: record.projectPermission
      ? Object.freeze({ ...record.projectPermission })
      : undefined,
  });
}

/** Flat, immutable catalog. It is the only source from which a run authority
 * is compiled; the returned run owns model visibility, validation and Host
 * dispatch for its lifetime. */
export class HostToolCatalog {
  private readonly records: ReadonlyMap<string, HostToolRecord>;

  constructor(records: readonly HostToolRecord[]) {
    const byName = new Map<string, HostToolRecord>();
    for (const candidate of records) {
      if (byName.has(candidate.name)) {
        throw new Error(`Duplicate Host tool record "${candidate.name}".`);
      }
      byName.set(candidate.name, freezeRecord(candidate));
    }
    this.records = readonlyMap(byName);
    Object.freeze(this);
  }

  get(name: string): HostToolRecord | undefined {
    return this.records.get(name);
  }

  list(): readonly HostToolRecord[] {
    return Object.freeze([...this.records.values()]);
  }

  openRun(options: HostToolOpenRunOptions): HostToolRun {
    const selected = this.records;
    const modelTools: ToolSet = {};
    for (const [name, record] of selected) {
      if (record.definition) modelTools[name] = record.definition;
    }
    const recordsView = selected;
    const names = new Set(selected.keys());
    const namesView = readonlySet(names);
    const authority: HostToolRunAuthority = Object.freeze({
      records: recordsView,
      names: namesView,
      has: (name: string) => names.has(name),
      get: (name: string) => selected.get(name),
      async validate(name: string, input: unknown) {
        const definition = selected.get(name)?.definition;
        if (!definition) {
          return {
            success: false as const,
            error: new Error(`Tool "${name}" is not authorized for this run.`),
          };
        }
        const schema = asSchema(definition.inputSchema);
        if (!schema.validate) {
          return {
            success: false as const,
            error: new Error(
              `Tool "${name}" has no enforceable input validator.`,
            ),
          };
        }
        return schema.validate(input);
      },
    });

    return Object.freeze({
      modelTools: Object.freeze({ ...modelTools }),
      authority,
      async dispatch(call: HostToolDispatchCall): Promise<unknown> {
        const record = selected.get(call.name);
        if (!record) {
          throw new HostToolDispatchError(
            "authority",
            `Tool "${call.name}" is not authorized for this run.`,
          );
        }
        const checked = await authority.validate(call.name, call.input);
        if (!checked.success) {
          throw new HostToolDispatchError(
            "schema",
            `Invalid arguments for "${call.name}": ${checked.error.message}`,
          );
        }
        const normalizedCall = Object.freeze({
          ...call,
          input: checked.value,
        });
        const guardDenial = await options.guard?.(normalizedCall, record);
        if (guardDenial) {
          throw new HostToolDispatchError("guard", guardDenial);
        }
        const approvalDenial = await options.requestApproval?.(
          normalizedCall,
          record,
        );
        if (approvalDenial) {
          throw new HostToolDispatchError("approval", approvalDenial);
        }
        if (!options.hostDispatcher) {
          throw new HostToolDispatchError(
            "implementation",
            `Host tool "${call.name}" has no runtime adapter.`,
          );
        }
        const result = await options.hostDispatcher(normalizedCall, record);
        const stateError = await options.validateState?.(
          result,
          normalizedCall,
          record,
        );
        if (stateError) {
          throw new HostToolDispatchError("state", stateError);
        }
        options.audit?.(normalizedCall, record);
        return result;
      },
    });
  }
}
