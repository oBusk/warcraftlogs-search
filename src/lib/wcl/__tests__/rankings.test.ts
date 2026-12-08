/**
 * @jest-environment node
 */
import {
    activeItemFilters,
    activeTalentFilters,
    needsCombatantInfo,
    trimCharacterRankings,
} from "../rankings";

const rawRanking = {
    name: "Someone",
    class: "Priest",
    spec: "Shadow",
    amount: 1234.5,
    hardModeLevel: 0,
    duration: 300000,
    startTime: 1700000000000,
    bracketData: 1,
    faction: 2,
    report: { code: "abc", fightID: 7, startTime: 1700000000000 },
    guild: { id: 1, name: "Guild", faction: 2 },
    server: { id: 3, name: "Server", region: "US" },
    talents: [
        { name: "Talent", id: 10, talentID: 20, points: 1, icon: "icon.jpg" },
    ],
    gear: [
        {
            name: "Helm",
            quality: "epic",
            id: 100,
            icon: "helm.jpg",
            itemLevel: "600",
            bonusIDs: ["1", "2"],
            gems: [{ id: "5", itemLevel: "600" }],
            permanentEnchant: "7",
            temporaryEnchant: "8",
        },
    ],
};

const rawCharacterRankings = {
    page: 1,
    hasMorePages: true,
    count: 42,
    rankings: [rawRanking],
};

describe("trimCharacterRankings", () => {
    test("keeps the pagination fields", () => {
        const { page, hasMorePages, count } =
            trimCharacterRankings(rawCharacterRankings);

        expect({ page, hasMorePages, count }).toEqual({
            page: 1,
            hasMorePages: true,
            count: 42,
        });
    });

    test("drops the ranking fields nothing reads", () => {
        const [ranking] = trimCharacterRankings(rawCharacterRankings).rankings;

        expect(Object.keys(ranking).sort()).toEqual([
            "amount",
            "class",
            "gear",
            "guild",
            "name",
            "report",
            "spec",
            "talents",
        ]);
    });

    test("keeps the fields rendering and filtering need", () => {
        const [ranking] = trimCharacterRankings(rawCharacterRankings).rankings;

        expect(ranking).toEqual({
            name: "Someone",
            class: "Priest",
            spec: "Shadow",
            amount: 1234.5,
            report: { code: "abc", fightID: 7, startTime: 1700000000000 },
            guild: { name: "Guild" },
            talents: [{ name: "Talent", talentID: 20 }],
            gear: [
                {
                    id: 100,
                    name: "Helm",
                    bonusIDs: ["1", "2"],
                    gems: [{ id: "5" }],
                    permanentEnchant: "7",
                    temporaryEnchant: "8",
                },
            ],
        });
    });

    test("tolerates a missing guild", () => {
        const [ranking] = trimCharacterRankings({
            ...rawCharacterRankings,
            rankings: [{ ...rawRanking, guild: null }],
        }).rankings;

        expect(ranking.guild).toBeNull();
    });

    test("tolerates missing talents and gear", () => {
        const [ranking] = trimCharacterRankings({
            ...rawCharacterRankings,
            rankings: [{ ...rawRanking, talents: undefined, gear: undefined }],
        }).rankings;

        expect(ranking.talents).toEqual([]);
        expect(ranking.gear).toEqual([]);
    });

    test("leaves gear without gems alone", () => {
        const [ranking] = trimCharacterRankings({
            ...rawCharacterRankings,
            rankings: [
                {
                    ...rawRanking,
                    gear: [{ ...rawRanking.gear[0], gems: undefined }],
                },
            ],
        }).rankings;

        expect(ranking.gear[0].gems).toBeUndefined();
    });

    test("shrinks the payload", () => {
        const before = JSON.stringify(rawCharacterRankings).length;
        const after = JSON.stringify(
            trimCharacterRankings(rawCharacterRankings),
        ).length;

        expect(after).toBeLessThan(before);
    });
});

describe("needsCombatantInfo", () => {
    const itemFilter = {
        name: "Helm",
        id: "",
        permanentEnchant: "",
        temporaryEnchant: "",
        bonusId: "",
        gemId: "",
    };

    test("is false without filters", () => {
        expect(needsCombatantInfo([], [])).toBe(false);
    });

    test("is true with a talent filter", () => {
        expect(needsCombatantInfo([{ talentId: "20" }], [])).toBe(true);
    });

    test("is true with an item filter", () => {
        expect(needsCombatantInfo([], [itemFilter])).toBe(true);
    });
});

describe("activeTalentFilters", () => {
    test("drops filters without a talentId or name", () => {
        expect(
            activeTalentFilters([{}, { name: "" }, { talentId: "20" }]),
        ).toEqual([{ talentId: "20" }]);
    });
});

describe("activeItemFilters", () => {
    const emptyItemFilter = {
        name: "",
        id: "",
        permanentEnchant: "",
        temporaryEnchant: "",
        bonusId: "",
        gemId: "",
    };

    test("drops filters with every field empty", () => {
        const gemFilter = { ...emptyItemFilter, gemId: "5" };

        expect(activeItemFilters([emptyItemFilter, gemFilter])).toEqual([
            gemFilter,
        ]);
    });
});
