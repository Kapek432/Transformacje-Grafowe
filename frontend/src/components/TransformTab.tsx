import { Alert, Button, Card, Grid, Group, SegmentedControl, Select, SimpleGrid, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useEffect, useMemo, useRef, useState, type Dispatch } from "react";
import { api } from "../api";
import type { DocumentAction } from "../lib/document";
import { danglingExplanation } from "../lib/explain";
import { transformationLayout } from "../lib/layout";
import { matchIds, sameMatch } from "../lib/match";
import { unionGraph } from "../lib/steps";
import type { Highlight } from "../lib/toCytoscape";
import type { ApplyResponse, DpoDocument, GraphData, MatchData, MatchInfo, MatchesResponse, Position } from "../lib/types";
import { validateDocument } from "../lib/validate";
import { GraphCanvas } from "./GraphCanvas";
import { Legend } from "./Legend";
import { MatchList } from "./MatchList";
import { StepAnimator } from "./StepAnimator";

interface Props {
  doc: DpoDocument;
  dispatch: Dispatch<DocumentAction>;
  examples: string[];
  onUpdate: (doc: DpoDocument) => void;
  dark: boolean;
}

interface PanelProps {
  title: string;
  graph: GraphData;
  positions: Record<string, Position>;
  highlight: Highlight;
  dark: boolean;
  fitKey: string;
}

function GraphPanel({ title, graph, positions, highlight, dark, fitKey }: PanelProps) {
  return (
    <Card withBorder radius="md" padding="sm">
      <Text fw={600} mb="xs">
        {title}
      </Text>
      <GraphCanvas graph={graph} positions={positions} highlight={highlight} dark={dark} height={380} fitKey={fitKey} />
    </Card>
  );
}

export function TransformTab({ doc, dispatch, examples, onUpdate, dark }: Props) {
  const [matches, setMatches] = useState<MatchesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [applied, setApplied] = useState<ApplyResponse | null>(null);
  const [view, setView] = useState("side");
  const [loadingRule, setLoadingRule] = useState(false);
  // Responses can arrive out of order, so only the latest apply request may update the view.
  const applyRequest = useRef(0);
  const ruleRequest = useRef(0);
  const previewNext = useRef(false);

  useEffect(() => () => {
    ruleRequest.current += 1;
  }, []);

  const choose = (match: MatchInfo, index: number) => {
    const chosen: MatchData = { nodes: match.nodes, edges: match.edges };
    const request = ++applyRequest.current;
    setSelected(index);
    setApplied(null);
    dispatch({ type: "setMatch", match: chosen });
    api
      .apply({ graph: doc.graph, rule: doc.rule, match: chosen })
      .then((response) => {
        if (request === applyRequest.current) setApplied(response);
      })
      .catch((exception) => {
        if (request !== applyRequest.current) return;
        setSelected(null);
        notifications.show({ color: "red", title: "Nie zastosowano reguły", message: (exception as Error).message });
      });
  };

  // Refetching only on graph or rule changes keeps setMatch and layout edits from triggering a loop.
  useEffect(() => {
    const autoPreview = previewNext.current;
    previewNext.current = false;
    setMatches(null);
    setSelected(null);
    setHovered(null);
    setApplied(null);
    setError(null);
    if (validateDocument(doc).length > 0) {
      setError("Popraw błędy w zakładce Edycja.");
      return;
    }
    let cancelled = false;
    api
      .findMatches({ graph: doc.graph, rule: doc.rule })
      .then((response) => {
        if (cancelled) return;
        if (doc.rule.match_labels && response.match_labels !== true) {
          dispatch({ type: "setMatch", match: undefined });
          throw new Error("Serwer nie obsługuje dopasowania etykiet. Uruchom go ponownie z aktualnego projektu.");
        }
        setMatches(response);
        const preset = doc.match ? response.matches.findIndex((m) => sameMatch(m, doc.match!)) : -1;
        if (preset >= 0) choose(response.matches[preset], preset);
        else if (doc.match) dispatch({ type: "setMatch", match: undefined });
        else if (autoPreview && !response.truncated && response.matches.length === 1 && response.matches[0].applicable) {
          choose(response.matches[0], 0);
        }
      })
      .catch((exception) => {
        if (!cancelled) setError((exception as Error).message);
      });
    return () => {
      cancelled = true;
      applyRequest.current += 1;
    };
  }, [doc.graph, doc.rule]);

  const active = hovered ?? selected;
  const activeMatch = active !== null ? matches?.matches[active] : undefined;
  const outcome = applied?.result;
  const resultGraph = outcome?.status === "applied" ? outcome.result_graph : null;
  const union = useMemo(
    () => (resultGraph ? unionGraph(doc.graph, resultGraph) : doc.graph),
    [doc.graph, resultGraph],
  );
  const positions = useMemo(
    () => transformationLayout(doc.graph, resultGraph, doc.layout?.G),
    [doc.graph, resultGraph, doc.layout?.G],
  );
  const hostHighlight: Highlight = {
    matched: activeMatch ? matchIds(activeMatch) : undefined,
    removed: hovered === null ? applied?.removed : undefined,
    dangling: activeMatch?.dangling_edge ?? null,
  };
  const fitKey = String(selected);

  const continueFromResult = () => {
    if (!resultGraph) return;
    const resultPositions = Object.fromEntries(resultGraph.nodes.map(({ id }) => [id, positions[id]]));
    previewNext.current = true;
    setApplied(null);
    onUpdate({
      ...doc,
      graph: resultGraph,
      match: undefined,
      layout: { ...doc.layout, G: resultPositions },
    });
  };

  const loadRule = async (name: string) => {
    const request = ++ruleRequest.current;
    setLoadingRule(true);
    try {
      const { rule, layout } = await api.readExample(name);
      if (request !== ruleRequest.current) return;
      previewNext.current = true;
      onUpdate({
        graph: doc.graph,
        rule,
        layout: { G: doc.layout?.G, L: layout?.L, K: layout?.K, R: layout?.R },
      });
    } catch (exception) {
      if (request === ruleRequest.current) {
        notifications.show({ color: "red", title: "Nie wczytano reguły", message: (exception as Error).message });
      }
    } finally {
      if (request === ruleRequest.current) setLoadingRule(false);
    }
  };

  const sideBySide = (
    <SimpleGrid cols={{ base: 1, md: 3 }}>
      <GraphPanel title="G (wejście)" graph={doc.graph} positions={positions} highlight={hostHighlight} dark={dark} fitKey="G" />
      {outcome?.status === "applied" && applied ? (
        <>
          <GraphPanel title="D (graf pośredni)" graph={outcome.intermediate_graph} positions={positions} highlight={{}} dark={dark} fitKey={fitKey} />
          <GraphPanel title="H (wynik)" graph={outcome.result_graph} positions={positions} highlight={{ added: applied.added }} dark={dark} fitKey={fitKey} />
        </>
      ) : outcome?.status === "rejected" && doc.match ? (
        <Alert color="red" title="Reguła odrzucona" style={{ gridColumn: "span 2" }}>
          {danglingExplanation(doc.rule, doc.match, doc.graph, outcome.edge_id)}
        </Alert>
      ) : (
        <Card withBorder radius="md" style={{ gridColumn: "span 2" }}>
          <Text c="dimmed">Wybierz dopasowanie z listy, żeby zobaczyć graf pośredni D i wynik H.</Text>
        </Card>
      )}
    </SimpleGrid>
  );

  return (
    <Grid gap="md">
      <Grid.Col span={{ base: 12, lg: 3 }}>
        <Card withBorder radius="md">
          <Text fw={600} mb="xs">
            Dopasowania L w G
          </Text>
          <MatchList response={matches} error={error} selected={selected} matchLabels={doc.rule.match_labels} onHover={setHovered} onSelect={choose} />
        </Card>
      </Grid.Col>
      <Grid.Col span={{ base: 12, lg: 9 }}>
        <Stack gap="md">
          <Group justify="space-between">
            <SegmentedControl
              value={view}
              onChange={setView}
              data={[
                { value: "side", label: "Obok siebie" },
                { value: "steps", label: "Krok po kroku" },
              ]}
            />
            <Group gap="xs">
              <Select
                aria-label="Wczytaj tylko regułę z przykładu"
                placeholder="Wczytaj tylko regułę…"
                data={examples}
                value={null}
                searchable
                disabled={loadingRule || examples.length === 0}
                onChange={(name) => name && void loadRule(name)}
              />
              <Button disabled={!resultGraph || loadingRule} onClick={continueFromResult}>
                Użyj H jako następnego G
              </Button>
            </Group>
          </Group>
          <Legend items={["interface", "matched", "removed", "added"]} />
          {view === "side" ? (
            sideBySide
          ) : resultGraph && applied && doc.match ? (
            <StepAnimator
              rule={doc.rule}
              match={doc.match}
              union={union}
              positions={positions}
              matched={matchIds(doc.match)}
              removed={applied.removed}
              added={applied.added}
              dark={dark}
            />
          ) : (
            <Alert color="blue" title="Animacja niedostępna">
              Wybierz dopasowanie, które można zastosować.
            </Alert>
          )}
        </Stack>
      </Grid.Col>
    </Grid>
  );
}
