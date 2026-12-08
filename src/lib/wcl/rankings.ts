import { cacheLife, cacheTag } from "next/cache";
import { cache } from "react";
import { type ItemFilterConfig } from "^/components/ItemPicker/ItemFilter";
import { type TalentFilterConfig } from "^/components/TalentPicker/TalentFilter";
import { MalformedUrlParameterError, UnsupportedQueryError } from "../Errors";
import { getClass, getGameData } from "./gameData";
import { wclFetch } from "./wclFetch";

/**
 * The shape WarcraftLogs actually returns. `characterRankings` is an opaque
 * JSON scalar (no GraphQL subselection), so this is documentation, not a
 * query contract — the fields below are only the ones the API is known to
 * include, and can't be relied on to be exhaustive.
 */
interface WclReport {
    code: string;
    fightID: number;
    startTime: number;
}

interface WclGuild {
    id: number;
    name: string;
    faction: number;
}

interface WclServer {
    id: number;
    name: string;
    region: string;
}

interface WclTalent {
    name: string;
    id: number;
    talentID: number;
    points: number;
    icon: string;
}

interface WclGem {
    id: string;
    itemLevel: string;
}

interface WclGear {
    name: string;
    quality: string;
    id: number;
    icon: string;
    itemLevel: string;
    bonusIDs: string[];
    gems?: WclGem[];
    permanentEnchant?: string;
    temporaryEnchant?: string;
}

interface WclRanking {
    name: string;
    class: string;
    spec: string;
    amount: number;
    hardModeLevel: number;
    duration: number;
    startTime: number;
    report: WclReport;
    guild: WclGuild | null;
    server: WclServer;
    bracketData: number;
    faction: number;
    talents?: WclTalent[];
    gear?: WclGear[];
}

interface WclCharacterRankings {
    page: number;
    hasMorePages: boolean;
    count: number;
    rankings: WclRanking[];
}

interface ErrorPayload {
    error: string;
}

function isErrorPayload(obj: unknown): obj is ErrorPayload {
    return typeof obj === "object" && obj !== null && "error" in obj;
}

interface Data {
    worldData: {
        encounter: {
            characterRankings: WclCharacterRankings | ErrorPayload | null;
        };
    };
}

interface TrimmedData {
    worldData: {
        encounter: {
            characterRankings: CharacterRankings | ErrorPayload | null;
        };
    };
}

/**
 * The subset of the WCL fields we cache and render. `Pick<>` from the `Wcl*`
 * types so a typo'd field name is a compile error rather than a silently
 * different key; nested fields are re-narrowed to their own trimmed type.
 */
type Guild = Pick<WclGuild, "name">;
type Talent = Pick<WclTalent, "name" | "talentID">;
type Gem = Pick<WclGem, "id">;
type Gear = Pick<
    WclGear,
    "id" | "name" | "bonusIDs" | "permanentEnchant" | "temporaryEnchant"
> & { gems?: Gem[] };
type Ranking = Pick<
    WclRanking,
    "name" | "class" | "spec" | "amount" | "report"
> & {
    guild: Guild | null;
    talents: Talent[];
    gear: Gear[];
};
interface CharacterRankings extends Pick<
    WclCharacterRankings,
    "page" | "hasMorePages" | "count"
> {
    rankings: Ranking[];
}

function trimGuild(guild: WclGuild | null): Guild | null {
    return guild ? { name: guild.name } : null;
}

function trimTalent({ name, talentID }: WclTalent): Talent {
    return { name, talentID };
}

function trimGem({ id }: WclGem): Gem {
    return { id };
}

function trimGear({
    id,
    name,
    bonusIDs,
    gems,
    permanentEnchant,
    temporaryEnchant,
}: WclGear): Gear {
    return {
        id,
        name,
        bonusIDs,
        gems: gems?.map(trimGem),
        permanentEnchant,
        temporaryEnchant,
    };
}

function trimRanking({
    name,
    class: className,
    spec,
    amount,
    report,
    guild,
    talents,
    gear,
}: WclRanking): Ranking {
    return {
        name,
        class: className,
        spec,
        amount,
        report,
        guild: trimGuild(guild),
        talents: talents?.map(trimTalent) ?? [],
        gear: gear?.map(trimGear) ?? [],
    };
}

export function trimCharacterRankings({
    page,
    hasMorePages,
    count,
    rankings,
}: WclCharacterRankings): CharacterRankings {
    return { page, hasMorePages, count, rankings: rankings.map(trimRanking) };
}

export function activeTalentFilters(
    talentFilters: TalentFilterConfig[],
): TalentFilterConfig[] {
    return talentFilters.filter(({ talentId, name }) => talentId || name);
}

export function activeItemFilters(
    itemFilters: ItemFilterConfig[],
): ItemFilterConfig[] {
    return itemFilters.filter((filter) => Object.values(filter).some(Boolean));
}

export function needsCombatantInfo(
    talentFilters: TalentFilterConfig[],
    itemFilters: ItemFilterConfig[],
): boolean {
    return talentFilters.length > 0 || itemFilters.length > 0;
}

export interface NullCharacterRankings extends CharacterRankings {
    filteredCount: number;
}

const getRankingsQuery = /* GraphQL */ `
    query getRankings(
        $encounter: Int!
        $difficulty: Int!
        $klassName: String
        $page: Int!
        $partition: Int
        $metric: CharacterRankingMetricType
        $region: String
        $specName: String
        $includeCombatantInfo: Boolean!
    ) {
        worldData {
            encounter(id: $encounter) {
                characterRankings(
                    includeCombatantInfo: $includeCombatantInfo
                    difficulty: $difficulty
                    className: $klassName
                    page: $page
                    partition: $partition
                    metric: $metric
                    serverRegion: $region
                    specName: $specName
                )
            }
        }
    }
`;

const getRankingsInternal = cache(async function getRankingsInternal(
    difficulty: number,
    encounter: number,
    klass: number | null,
    page: number,
    partition: number | null,
    metric: string,
    region: string | null,
    spec: number | null,
    talentFiltersJson: string,
    itemFiltersJson: string,
): Promise<NullCharacterRankings> {
    const talentFilters = activeTalentFilters(JSON.parse(talentFiltersJson));
    const itemFilters = activeItemFilters(JSON.parse(itemFiltersJson));
    let klassName: string | undefined;
    let specName: string | undefined;

    const { zones } = await getGameData();

    const zone = zones.find((z) =>
        z.encounters.some((e) => e.id === encounter),
    );

    if (zone == null) {
        throw new MalformedUrlParameterError(
            `Zone with encounter ${encounter} not found`,
        );
    }

    if (partition == null) {
        // Internally set partition to be first value
        partition = zone.partitions[0].id;
    }

    if (klass != null) {
        const { slug, specs } = await getClass(klass);

        klassName = slug;

        if (spec != null) {
            specName = specs.find(({ id }) => `${id}` === `${spec}`)?.name;
        }
    }

    const includeCombatantInfo = needsCombatantInfo(talentFilters, itemFilters);

    async function getPage() {
        "use cache: remote";

        cacheLife("rankings");
        cacheTag("rankings");

        const {
            worldData: {
                encounter: { characterRankings },
            },
        } = await wclFetch<Data>(getRankingsQuery, {
            encounter,
            partition,
            metric,
            difficulty,
            klassName,
            specName,
            page,
            region,
            includeCombatantInfo,
        });

        const result: TrimmedData = {
            worldData: {
                encounter: {
                    characterRankings:
                        characterRankings == null ||
                        isErrorPayload(characterRankings)
                            ? characterRankings
                            : trimCharacterRankings(characterRankings),
                },
            },
        };

        console.log("[rankings-cache] miss", {
            encounter,
            difficulty,
            partition,
            metric,
            region,
            klassName,
            specName,
            page,
            includeCombatantInfo,
            bytes: Buffer.byteLength(JSON.stringify(result)),
        });

        return result;
    }

    const {
        worldData: {
            encounter: { characterRankings: pageRankings },
        },
    } = await getPage();

    if (isErrorPayload(pageRankings)) {
        throw new UnsupportedQueryError(pageRankings.error);
    }

    let characterRankings: NullCharacterRankings =
        pageRankings == null
            ? {
                  page,
                  count: 0,
                  filteredCount: 0,
                  hasMorePages: false,
                  rankings: new Array<Ranking>(),
              }
            : { ...pageRankings, filteredCount: pageRankings.count };

    if (talentFilters.length > 0) {
        const rankings = characterRankings.rankings.reduce((acc, ranking) => {
            const matches = talentFilters.every((filter) =>
                ranking.talents.some((talent) =>
                    filter.talentId
                        ? `${talent.talentID}` === filter.talentId
                        : filter.name
                          ? talent.name
                                .toLowerCase()
                                .includes(filter.name.toLowerCase())
                          : false,
                ),
            );

            if (matches) {
                return [...acc, ranking];
            }

            return acc;
        }, new Array<Ranking>());

        characterRankings = {
            ...characterRankings,
            filteredCount: rankings.length,
            rankings,
        };
    }

    if (itemFilters.length > 0) {
        const rankings = characterRankings.rankings.reduce((acc, ranking) => {
            const matches = itemFilters.every((filter) =>
                ranking.gear.some((gear) => {
                    if (filter.id) {
                        if (`${gear.id}` !== filter.id) {
                            return false;
                        }
                    } else if (filter.name) {
                        if (
                            !gear.name
                                .toLowerCase()
                                .includes(filter.name.toLowerCase())
                        ) {
                            return false;
                        }
                    }

                    if (filter.permanentEnchant) {
                        if (gear.permanentEnchant !== filter.permanentEnchant) {
                            return false;
                        }
                    }

                    if (filter.temporaryEnchant) {
                        if (gear.temporaryEnchant !== filter.temporaryEnchant) {
                            return false;
                        }
                    }

                    if (filter.gemId) {
                        if (!gear.gems?.some(({ id }) => id === filter.gemId)) {
                            return false;
                        }
                    }

                    if (filter.bonusId) {
                        if (
                            !gear.bonusIDs.some(
                                (bonusId) => bonusId === filter.bonusId,
                            )
                        ) {
                            return false;
                        }
                    }

                    return true;
                }),
            );

            if (matches) {
                return [...acc, ranking];
            }

            return acc;
        }, new Array<Ranking>());

        characterRankings = {
            ...characterRankings,
            filteredCount: rankings.length,
            rankings,
        };
    }

    return characterRankings;
});

async function getRankings({
    difficulty,
    encounter,
    klass,
    page,
    partition,
    metric,
    region,
    spec,
    talents,
    itemFilters,
}: {
    difficulty: number;
    encounter: number;
    klass: number | null;
    page: number;
    partition: number | null;
    metric: string;
    region: string | null;
    spec: number | null;
    talents: TalentFilterConfig[];
    itemFilters: ItemFilterConfig[];
}): Promise<NullCharacterRankings> {
    return getRankingsInternal(
        difficulty,
        encounter,
        klass,
        page,
        partition,
        metric,
        region,
        spec,
        JSON.stringify(talents),
        JSON.stringify(itemFilters),
    );
}

export default getRankings;
