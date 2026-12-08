import {
    type ParsedParams,
    parseParams,
    type RawParams,
    toParams,
} from "../Params";

describe("Params utils", () => {
    test("parseParams returns defaults when params missing", () => {
        const parsed = parseParams(new URLSearchParams());
        expect(parsed).toEqual({
            region: null,
            zone: 46,
            encounter: 3176,
            difficulty: 5,
            partition: null,
            metric: "dps",
            classId: null,
            specId: null,
            page: 1,
            talents: [],
            itemFilters: [],
        });
    });

    test("toParams and parseParams round trip", () => {
        const params = {
            region: "US",
            zone: 1,
            encounter: 2,
            difficulty: 3,
            partition: 4,
            metric: "hps",
            classId: 5,
            specId: 6,
            page: 7,
            talents: [{ name: "a", talentId: "b" }],
            itemFilters: [
                {
                    name: "helm",
                    id: "1",
                    permanentEnchant: "2",
                    temporaryEnchant: "3",
                    bonusId: "4",
                    gemId: "5",
                },
            ],
        } satisfies ParsedParams;

        const sp = toParams(params);
        const roundTripped = parseParams(sp);
        expect(roundTripped).toEqual(params);
    });

    test("classId, specId and itemFilters use their own names as URL keys", () => {
        const itemFilters = [
            {
                name: "helm",
                id: "1",
                permanentEnchant: "",
                temporaryEnchant: "",
                bonusId: "",
                gemId: "",
            },
        ];
        const params = {
            ...parseParams(new URLSearchParams()),
            classId: 5,
            specId: 6,
            itemFilters,
        } satisfies ParsedParams;

        const sp = toParams(params);
        expect([...sp.keys()].sort()).toEqual([
            "classId",
            "itemFilters",
            "specId",
        ]);

        const raw: RawParams = Object.fromEntries(sp);
        expect(raw).toEqual({
            classId: "5",
            specId: "6",
            itemFilters: JSON.stringify(itemFilters),
        });

        const parsed = parseParams(raw);
        expect(parsed.classId).toBe(5);
        expect(parsed.specId).toBe(6);
        expect(parsed.itemFilters).toEqual(itemFilters);
    });

    test("toParams omits defaults", () => {
        const defaultParams = parseParams(new URLSearchParams());
        const sp = toParams(defaultParams);
        expect(sp.toString()).toBe("");
    });

    test("toParams keeps defaults when pruneDefaults is false", () => {
        const defaultParams = parseParams(new URLSearchParams());
        const sp = toParams(defaultParams, { pruneDefaults: false });

        expect(sp.toString()).toBe(
            "zone=46&encounter=3176&difficulty=5&metric=dps&page=1",
        );
    });

    test("toParams prunes empty arrays regardless of pruneDefaults", () => {
        const params = parseParams(new URLSearchParams());
        params.talents = [];
        params.itemFilters = [];

        const sp = toParams(params, { pruneDefaults: false });

        expect(sp.has("talents")).toBe(false);
        expect(sp.has("itemFilters")).toBe(false);
    });

    test("toParams keeps non-empty arrays when provided", () => {
        const params = parseParams(new URLSearchParams());
        params.talents = [{ name: "a", talentId: "b" }];
        params.itemFilters = [
            {
                name: "helm",
                id: "1",
                permanentEnchant: "2",
                temporaryEnchant: "3",
                bonusId: "4",
                gemId: "5",
            },
        ];

        const sp = toParams(params, { pruneDefaults: false });

        expect(sp.get("talents")).toBe(
            JSON.stringify([{ name: "a", talentId: "b" }]),
        );
        expect(sp.get("itemFilters")).toBe(
            JSON.stringify([
                {
                    name: "helm",
                    id: "1",
                    permanentEnchant: "2",
                    temporaryEnchant: "3",
                    bonusId: "4",
                    gemId: "5",
                },
            ]),
        );
    });

    test("parseParams throws when number param is invalid", () => {
        expect(() =>
            parseParams(new URLSearchParams({ zone: "not-a-number" })),
        ).toThrow("Malformed parameter: zone is not a valid number");
    });

    test("parseParams throws when the page param is invalid", () => {
        expect(() => parseParams(new URLSearchParams({ page: "1,2" }))).toThrow(
            "Malformed parameter: page is not a valid number",
        );
    });

    test("parseParams throws when JSON params are invalid", () => {
        expect(() =>
            parseParams(new URLSearchParams({ talents: "not-json" })),
        ).toThrow("Malformed parameter: talents is not a valid JSON");
    });

    test.each([
        ["talents", '{"a":1}', "talents is not an array"],
        ["talents", "null", "talents is not an array"],
        ["itemFilters", '"helm"', "itemFilters is not an array"],
        ["talents", "[1]", "talents[0] is not an object"],
        ["talents", "[null]", "talents[0] is not an object"],
        ["itemFilters", '[{"name":"a"},[]]', "itemFilters[1] is not an object"],
        ["talents", '[{"name":5}]', "talents[0].name is not a string"],
        [
            "talents",
            '[{"talentId":null}]',
            "talents[0].talentId is not a string",
        ],
        ["itemFilters", '[{"id":1}]', "itemFilters[0].id is not a string"],
        [
            "itemFilters",
            '[{"name":"a","gemId":{}}]',
            "itemFilters[0].gemId is not a string",
        ],
    ] as const)(
        "parseParams rejects malformed %s=%s",
        (key, value, message) => {
            expect(() =>
                parseParams(new URLSearchParams({ [key]: value })),
            ).toThrow(`Malformed parameter: ${message}`);
        },
    );

    test("parseParams accepts filters with absent fields", () => {
        const parsed = parseParams(
            new URLSearchParams({
                talents: '[{"name":"a"},{}]',
                itemFilters: '[{"id":"1"}]',
            }),
        );

        expect(parsed.talents).toEqual([{ name: "a" }, {}]);
        expect(parsed.itemFilters).toEqual([{ id: "1" }]);
    });

    test("parseParams decodes JSON params", () => {
        const filters = [
            {
                name: "test",
                id: "1",
                permanentEnchant: "2",
                temporaryEnchant: "3",
                bonusId: "4",
                gemId: "5",
            },
        ];

        const parsed = parseParams(
            new URLSearchParams({ itemFilters: JSON.stringify(filters) }),
        );

        expect(parsed.itemFilters).toEqual(filters);
    });
});
