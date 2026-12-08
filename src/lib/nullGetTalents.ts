import { cacheLife, cacheTag } from "next/cache";
import { MalformedUrlParameterError } from "./Errors";
import { getTalentTrees } from "./raidbots/getTalentTrees";
import { type TalentNode } from "./raidbots/TalentTree";
import { getClass } from "./wcl/gameData";

/**
 * A terrible name for our own representation of talents.
 */
export interface NullTalent {
    name: string;
    talentId: number;
}

/**
 * Method that takes WCL classId and specId and returns a deduplicated list of talents
 * from Raidbots static talents data
 */
export async function nullGetTalents(
    /** According to WCL */
    classId: number,
    /** According to WCL (which seems to match with WoW) */
    specId: number,
) {
    const klass = await getClass(classId);

    const spec = klass.specs.find(({ id }) => `${id}` === `${specId}`);

    if (spec == null) {
        throw new MalformedUrlParameterError(
            `Could not find spec with id ${specId} for class ${klass.name}`,
        );
    }

    const talents = await getSpecTalents(klass.name, spec.name);

    if (talents == null) {
        throw new MalformedUrlParameterError(
            `No talent tree found for classId: ${classId}, specId: ${specId}`,
        );
    }

    return talents;
}

async function getSpecTalents(
    className: string,
    specName: string,
): Promise<NullTalent[] | null> {
    "use cache: remote";

    cacheTag("talents");

    const talentTrees = await getTalentTrees();

    const talentTree = talentTrees.find(
        // Use names because WarcarftLogs IDs does not match with Raidbots IDs
        (x) => x.className === className && x.specName === specName,
    );

    if (talentTree == null) {
        cacheLife("minutes");
        return null;
    }

    cacheLife("patch");

    const { classNodes, specNodes, heroNodes, subTreeNodes } = talentTree;

    const talentNodes = [
        ...classNodes,
        ...specNodes,
        ...heroNodes,
        ...subTreeNodes,
    ];

    const nullTalents = talentNodesToNullTalents(talentNodes);

    const deduplicated: NullTalent[] = [];

    nullTalents.forEach((talent) => {
        if (
            deduplicated.find(
                (x) => x.name === talent.name && x.talentId === talent.talentId,
            ) == null
        ) {
            deduplicated.push(talent);
        }
    });

    console.log("[talents-cache] miss", {
        className,
        specName,
        bytes: Buffer.byteLength(JSON.stringify(deduplicated)),
    });

    return deduplicated;
}

function talentNodesToNullTalents(talentNodes: TalentNode[]): NullTalent[] {
    return talentNodes.flatMap((talentNode): NullTalent[] => {
        const entries = talentNode.entries;

        if (entries.length === 0) {
            console.warn("Talent", talentNode, "has no entries");
            return [];
        }

        if (entries.some((entry) => entry.id == null || entry.name == null)) {
            console.warn(
                "Talent",
                talentNode,
                "has entries with no id or no name",
            );
            return [];
        }

        return entries.map(({ name, id }) => ({ name, talentId: id }));
    });
}
