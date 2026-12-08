import { ReadonlyURLSearchParams } from "next/navigation";
import { type ItemFilterConfig } from "^/components/ItemPicker/ItemFilter";
import { type TalentFilterConfig } from "^/components/TalentPicker/TalentFilter";
import { MalformedUrlParameterError } from "./Errors";

interface ParamTypeMeta {
    canonical: boolean;
    indexable: boolean;
}

interface ParamTypeString extends ParamTypeMeta {
    type: "string";
    default: string | null;
}

interface ParamTypeNumber extends ParamTypeMeta {
    type: "number";
    default: number | null;
}

interface ParamTypeTalentFilter extends ParamTypeMeta {
    type: "talentFilter";
    default: TalentFilterConfig[] | null;
}

interface ParamTypeItemFilters extends ParamTypeMeta {
    type: "itemFilters";
    // Defaults to an ItemFilterConfig[] array
    default: ItemFilterConfig[] | null;
}

function isParamTypeString(paramType: ParamType): paramType is ParamTypeString {
    return paramType.type === "string";
}

function isParamTypeNumber(paramType: ParamType): paramType is ParamTypeNumber {
    return paramType.type === "number";
}

function isParamTypeTalentFilter(
    paramType: ParamType,
): paramType is ParamTypeTalentFilter {
    return paramType.type === "talentFilter";
}

function isParamTypeItemsFilter(
    paramType: ParamType,
): paramType is ParamTypeItemFilters {
    return paramType.type === "itemFilters";
}

type ParamType =
    | ParamTypeString
    | ParamTypeNumber
    | ParamTypeTalentFilter
    | ParamTypeItemFilters;

export const paramTypes = Object.freeze({
    region: {
        type: "string",
        default: null,
        canonical: true,
        indexable: false,
    },
    zone: {
        type: "number",
        default: 46, // The Voidspire
        canonical: true,
        indexable: true,
    },
    encounter: {
        type: "number",
        default: 3176, // Imperator Averzian
        canonical: true,
        indexable: true,
    },
    difficulty: {
        type: "number",
        default: 5, // Mythic
        canonical: true,
        indexable: true,
    },
    partition: {
        type: "number",
        default: null, // Let the API decide
        canonical: true,
        indexable: false,
    },
    metric: {
        type: "string",
        default: "dps",
        canonical: true,
        indexable: false,
    },
    classId: {
        type: "number",
        default: null,
        canonical: true,
        indexable: false,
    },
    specId: {
        type: "number",
        default: null,
        canonical: true,
        indexable: false,
    },
    page: {
        type: "number",
        default: 1,
        canonical: false,
        indexable: false,
    },
    talents: {
        type: "talentFilter",
        default: new Array<TalentFilterConfig>(),
        canonical: true,
        indexable: false,
    },
    itemFilters: {
        type: "itemFilters",
        default: new Array<ItemFilterConfig>(),
        canonical: true,
        indexable: false,
    },
} as const satisfies Record<string, ParamType>);

type ParamTypes = typeof paramTypes;
export type ParamKey = keyof ParamTypes;
type ParamTypeType<T extends ParamKey> = ParamTypes[T]["type"];
type ParamTypeDefault<T extends ParamKey> = ParamTypes[T]["default"];
export type RawParams = Partial<Record<ParamKey, string>>;
// Extract type for each property from the above
export type ParsedParams = {
    [K in ParamKey]:
        | (ParamTypeType<K> extends "number"
              ? number
              : ParamTypeType<K> extends "talentFilter"
                ? TalentFilterConfig[]
                : ParamTypeType<K> extends "itemFilters"
                  ? ItemFilterConfig[]
                  : string)
        | ParamTypeDefault<K>;
};

const filterFieldsByType = {
    talentFilter: ["name", "talentId"],
    itemFilters: [
        "name",
        "id",
        "permanentEnchant",
        "temporaryEnchant",
        "bonusId",
        "gemId",
    ],
} as const satisfies {
    talentFilter: readonly (keyof TalentFilterConfig)[];
    itemFilters: readonly (keyof ItemFilterConfig)[];
};

function parseFilterArray(
    key: ParamKey,
    json: unknown,
    fields: readonly string[],
): unknown[] {
    if (!Array.isArray(json)) {
        throw new MalformedUrlParameterError(`${key} is not an array`);
    }

    json.forEach((entry: unknown, index) => {
        if (
            typeof entry !== "object" ||
            entry === null ||
            Array.isArray(entry)
        ) {
            throw new MalformedUrlParameterError(
                `${key}[${index}] is not an object`,
            );
        }

        for (const field of fields) {
            const fieldValue: unknown = (entry as Record<string, unknown>)[
                field
            ];
            if (fieldValue !== undefined && typeof fieldValue !== "string") {
                throw new MalformedUrlParameterError(
                    `${key}[${index}].${field} is not a string`,
                );
            }
        }
    });

    return json;
}

export function parseParams(
    params: URLSearchParams | ReadonlyURLSearchParams | RawParams,
): ParsedParams {
    const getParam = (key: ParamKey) =>
        params instanceof URLSearchParams ||
        params instanceof ReadonlyURLSearchParams
            ? params.get(key)
            : params[key];

    const parsedParams: Partial<Record<ParamKey, unknown>> = {};

    for (const key of Object.keys(paramTypes) as ParamKey[]) {
        const { type, default: defaultValue } = paramTypes[key];
        const value = getParam(key);

        if (value == null) {
            parsedParams[key] = defaultValue;
        } else if (type === "number") {
            const numValue = Number(value);
            if (isNaN(numValue)) {
                throw new MalformedUrlParameterError(
                    `${key} is not a valid number`,
                );
            }
            parsedParams[key] = numValue;
        } else if (type === "talentFilter" || type === "itemFilters") {
            let json: unknown;
            try {
                json = JSON.parse(value);
            } catch {
                throw new MalformedUrlParameterError(
                    `${key} is not a valid JSON`,
                );
            }
            parsedParams[key] = parseFilterArray(
                key,
                json,
                filterFieldsByType[type],
            );
        } else {
            parsedParams[key] = value;
        }
    }

    return parsedParams as ParsedParams;
}

/** Utility that takes an object in the format we use for data, if it matches default, we also delete the property */
export function toParams(
    params: ParsedParams,
    options: {
        /**
         * If `true` (default), parameters with default values are omitted.
         * If `false`, all parameters are included.
         */
        pruneDefaults?: boolean;
    } = {},
): URLSearchParams {
    const { pruneDefaults = true } = options;
    const searchParams = new URLSearchParams();

    for (const [key, definition] of Object.entries(paramTypes)) {
        const value = params[key as ParamKey];

        if (value == null) {
            continue;
        }

        if (isParamTypeNumber(definition)) {
            if (typeof value !== "number") {
                throw new MalformedUrlParameterError(
                    `Expected ${key} to be a number, got ${typeof value}`,
                );
            }

            if (!pruneDefaults || value !== definition.default) {
                searchParams.set(key, `${value}`);
            }
        }

        if (isParamTypeTalentFilter(definition)) {
            if (!Array.isArray(value)) {
                throw new MalformedUrlParameterError(
                    `Expected ${key} to be an array, got ${typeof value}`,
                );
            }

            if (value.length === 0) {
                continue;
            }

            if (
                !pruneDefaults ||
                JSON.stringify(value) !== JSON.stringify(definition.default)
            ) {
                searchParams.set(key, JSON.stringify(value));
            }
        }

        if (isParamTypeString(definition)) {
            if (typeof value !== "string") {
                throw new MalformedUrlParameterError(
                    `Expected ${key} to be a string, got ${typeof value}`,
                );
            }

            if (!pruneDefaults || value !== definition.default) {
                searchParams.set(key, value);
            }
        }

        if (isParamTypeItemsFilter(definition)) {
            if (!Array.isArray(value)) {
                throw new MalformedUrlParameterError(
                    `Expected ${key} to be an array, got ${typeof value}`,
                );
            }

            if (value.length === 0) {
                continue;
            }

            if (
                !pruneDefaults ||
                JSON.stringify(value) !== JSON.stringify(definition.default)
            ) {
                searchParams.set(key, JSON.stringify(value));
            }
        }
    }

    return searchParams;
}
