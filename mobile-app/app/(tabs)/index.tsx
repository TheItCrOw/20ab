import React, { useCallback, useLayoutEffect, useState } from 'react';
import {
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  View as RNView,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';

import { Text } from '@/components/Themed';
import Colors, { accent, loss } from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Game, Player, TrumpSuit } from '@/models/types';
import {
  getPlayers,
  getActiveGame,
  saveActiveGame,
  saveGame,
  deleteGame,
  seedPlayersIfEmpty,
  runDataWipeIfNeeded,
} from '@/services/storage';
import {
  createGame,
  addRound,
  undoLastRound,
  buildRoundMoves,
  getCurrentTurnPlayer,
  getDealer,
  buildMisdealRound,
  buildTiebreakMoves,
  addTiebreakRound,
  undoLastTiebreakRound,
  getTiebreakTurnPlayer,
  getTiebreakScore,
} from '@/services/gameLogic';
import PlayerSelector from '@/components/PlayerSelector';
import ScoreBoard from '@/components/ScoreBoard';
import TrumpSelector from '@/components/TrumpSelector';
import RoundInput from '@/components/RoundInput';
import GameHistory from '@/components/GameHistory';
import GameFinished from '@/components/GameFinished';
import StarterSelect from '@/components/StarterSelect';
import OrderSetup from '@/components/OrderSetup';

type Phase = 'loading' | 'no_game' | 'starter_select' | 'order_setup' | 'trump_select' | 'score_input' | 'game_finished' | 'draw_detected' | 'tiebreak_starter' | 'tiebreak_trump' | 'tiebreak_input';

export default function GameScreen() {
  const colorScheme = useColorScheme() ?? 'dark';
  const colors = Colors[colorScheme];
  const accentColor = colorScheme === 'dark' ? accent.dark : accent.light;
  const lossColor = colorScheme === 'dark' ? loss.dark : loss.light;

  const [players, setPlayers] = useState<Player[]>([]);
  const [game, setGame] = useState<Game | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [selectedTrump, setSelectedTrump] = useState<TrumpSuit | null>(null);
  const [showAbandonModal, setShowAbandonModal] = useState(false);
  const [playerOrder, setPlayerOrder] = useState<string[]>([]);
  const [pendingParticipants, setPendingParticipants] = useState<string[]>([]);
  const [starter, setStarter] = useState<string | null>(null);

  const navigation = useNavigation();
  const isActiveGame = phase === 'trump_select' || phase === 'score_input' || phase === 'tiebreak_trump' || phase === 'tiebreak_input';

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: isActiveGame
        ? () => (
            <TouchableOpacity
              style={{ paddingHorizontal: 12 }}
              onPress={() => setShowAbandonModal(true)}
            >
              <Text style={{ color: lossColor, fontSize: 14, fontWeight: '600' }}>Abandon</Text>
            </TouchableOpacity>
          )
        : undefined,
    });
  }, [navigation, isActiveGame, lossColor]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [])
  );

  async function loadData() {
    await runDataWipeIfNeeded();
    await seedPlayersIfEmpty();
    const [loadedPlayers, activeGame] = await Promise.all([
      getPlayers(),
      getActiveGame(),
    ]);
    setPlayers(loadedPlayers);
    setGame(activeGame);

    if (!activeGame) {
      setPhase('no_game');
    } else if (!activeGame.inProgress) {
      setPhase('game_finished');
    } else if (activeGame.tiebreak && !activeGame.loser) {
      // Tiebreak in progress — resume at the right step
      setPlayerOrder(activeGame.dealOrder ?? activeGame.participants);
      if (!activeGame.tiebreak.starter) {
        setPhase('draw_detected');
      } else {
        setPhase('tiebreak_trump');
      }
    } else {
      setPlayerOrder(activeGame.dealOrder ?? activeGame.participants);
      setPhase('trump_select');
    }
  }

  function handleStartGame(selectedUsernames: string[]) {
    setPendingParticipants(selectedUsernames);
    setPhase('starter_select');
  }

  function handleStarterSelected(starterUsername: string) {
    setStarter(starterUsername);
    // Place starter first in the initial order
    const rest = pendingParticipants.filter((u) => u !== starterUsername);
    setPlayerOrder([starterUsername, ...rest]);
    setPhase('order_setup');
  }

  async function handleOrderConfirmed(dealOrder: string[]) {
    const newGame = createGame(pendingParticipants, dealOrder);
    setGame(newGame);
    setPlayerOrder(dealOrder);
    await saveActiveGame(newGame);
    setPhase('trump_select');
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }

  function handleTrumpSelected(trump: TrumpSuit) {
    setSelectedTrump(trump);
    setPhase('score_input');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  async function handleSubmitRound(
    deltas: Record<string, number>,
    sittingOut: Set<string>
  ) {
    if (!game || !selectedTrump) return;

    const moves = buildRoundMoves(game, selectedTrump, deltas, sittingOut);
    const updated = addRound(game, selectedTrump, moves);
    setGame(updated);

    if (updated.tiebreak && !updated.loser) {
      // Draw detected — enter tiebreak flow
      await saveActiveGame(updated);
      setSelectedTrump(null);
      setPhase('draw_detected');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } else if (updated.inProgress) {
      await saveActiveGame(updated);
      setSelectedTrump(null);
      setPhase('trump_select');
    } else {
      await saveGame(updated);
      await saveActiveGame(null);
      setPhase('game_finished');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }

  async function handleMisdeal(trump: TrumpSuit) {
    if (!game) return;
    const roundNumber = game.rounds.length + 1;
    const dealer = getDealer(game, roundNumber);
    const misdealRound = buildMisdealRound(game, trump, dealer);
    const updated = addRound(game, trump, misdealRound.moves);
    // Mark the last round as misdeal
    updated.rounds[updated.rounds.length - 1].misdeal = true;
    setGame(updated);
    await saveActiveGame(updated);
    setSelectedTrump(null);
    setPhase('trump_select');
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  }

  async function handleUndo() {
    if (!game || game.rounds.length === 0) return;
    const updated = undoLastRound(game);
    setGame(updated);
    await saveActiveGame(updated);
    setSelectedTrump(null);
    setPhase('trump_select');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }

  async function confirmAbandon() {
    setShowAbandonModal(false);
    setGame(null);
    setSelectedTrump(null);
    setPlayerOrder([]);
    setPendingParticipants([]);
    setStarter(null);
    await saveActiveGame(null);
    setPhase('no_game');
  }

  async function handleNewGame() {
    setGame(null);
    setSelectedTrump(null);
    setPlayerOrder([]);
    setPendingParticipants([]);
    setStarter(null);
    await saveActiveGame(null);
    setPhase('no_game');
  }

  async function handleRematch() {
    if (!game) return;
    const participants = game.participants;
    const loser = game.loser ?? participants[0];
    // Place loser first, rest keep their order
    const rest = participants.filter((u) => u !== loser);
    const order = [loser, ...rest];

    setGame(null);
    setSelectedTrump(null);
    await saveActiveGame(null);

    setPendingParticipants(participants);
    setStarter(loser);
    setPlayerOrder(order);
    setPhase('order_setup');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }

  async function handleUndoFinished() {
    if (!game) return;

    if (game.tiebreak && game.tiebreak.rounds.length > 0) {
      // Game ended via tiebreak — undo the last tiebreak round
      const updated = undoLastTiebreakRound(game);
      setGame(updated);
      await deleteGame(game.id);
      await saveActiveGame(updated);
      setSelectedTrump(null);
      setPhase('tiebreak_trump');
    } else {
      // Game ended via normal round — undo the last round
      const updated = undoLastRound(game);
      setGame(updated);
      await deleteGame(game.id);
      await saveActiveGame(updated);
      setSelectedTrump(null);
      setPhase('trump_select');
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }

  // --- Tiebreak handlers ---

  async function handleTiebreakStarterSelected(starterUsername: string) {
    if (!game || !game.tiebreak) return;
    const updated: Game = {
      ...game,
      tiebreak: { ...game.tiebreak, starter: starterUsername },
    };
    setGame(updated);
    await saveActiveGame(updated);
    setPhase('tiebreak_trump');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  function handleTiebreakTrumpSelected(trump: TrumpSuit) {
    setSelectedTrump(trump);
    setPhase('tiebreak_input');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  async function handleTiebreakSubmitRound(
    deltas: Record<string, number>,
    sittingOut: Set<string>
  ) {
    if (!game || !selectedTrump || !game.tiebreak) return;

    const moves = buildTiebreakMoves(game, selectedTrump, deltas);
    const updated = addTiebreakRound(game, selectedTrump, moves);
    setGame(updated);

    if (!updated.inProgress && updated.loser) {
      // Tiebreak resolved
      await saveGame(updated);
      await saveActiveGame(null);
      setPhase('game_finished');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      // Still tied — play another tiebreak round
      await saveActiveGame(updated);
      setSelectedTrump(null);
      setPhase('tiebreak_trump');
    }
  }

  async function handleTiebreakUndo() {
    if (!game || !game.tiebreak) return;
    if (game.tiebreak.rounds.length === 0) return;
    const updated = undoLastTiebreakRound(game);
    setGame(updated);
    await saveActiveGame(updated);
    setSelectedTrump(null);
    setPhase('tiebreak_trump');
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }

  // --- Render phases ---

  if (phase === 'loading') {
    return (
      <RNView style={[styles.center, { backgroundColor: colors.background }]}>
        <Text>Loading...</Text>
      </RNView>
    );
  }

  if (phase === 'no_game') {
    return <PlayerSelector players={players} onStart={handleStartGame} />;
  }

  if (phase === 'starter_select') {
    return (
      <StarterSelect
        participants={pendingParticipants}
        onSelect={handleStarterSelected}
        onBack={() => setPhase('no_game')}
      />
    );
  }

  if (phase === 'order_setup' && starter) {
    return (
      <OrderSetup
        initialOrder={playerOrder}
        starter={starter}
        onConfirm={handleOrderConfirmed}
        onBack={() => setPhase('starter_select')}
      />
    );
  }

  if (phase === 'game_finished' && game) {
    return (
      <GameFinished game={game} players={players} onNewGame={handleNewGame} onRematch={handleRematch} onUndo={handleUndoFinished} />
    );
  }

  // --- Draw / tiebreak phases ---

  if (phase === 'draw_detected' && game?.tiebreak) {
    const tiedNames = game.tiebreak.players
      .map((u) => players.find((p) => p.username === u)?.name ?? u)
      .join(' & ');
    return (
      <RNView style={[styles.center, { backgroundColor: colors.background, padding: 32 }]}>
        <Text style={{ fontSize: 48, marginBottom: 12 }}>🤝</Text>
        <Text style={{ fontSize: 26, fontWeight: '800', color: colors.text, textAlign: 'center', marginBottom: 8 }}>
          Draw!
        </Text>
        <Text style={{ fontSize: 15, color: colors.textSecondary, textAlign: 'center', lineHeight: 22, marginBottom: 32 }}>
          {tiedNames} are tied.{'\n'}They must play a tiebreaker round.
        </Text>
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: accentColor, borderColor: accentColor, paddingHorizontal: 40 }]}
          onPress={() => setPhase('tiebreak_starter')}
          activeOpacity={0.85}
        >
          <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }}>Continue</Text>
        </TouchableOpacity>
      </RNView>
    );
  }

  if (phase === 'tiebreak_starter' && game?.tiebreak) {
    return (
      <StarterSelect
        participants={game.tiebreak.players}
        onSelect={handleTiebreakStarterSelected}
        onBack={() => setPhase('draw_detected')}
      />
    );
  }

  if (phase === 'tiebreak_trump' && game?.tiebreak) {
    const tb = game.tiebreak;
    const roundNum = tb.rounds.length + 1;
    return (
      <RNView style={[styles.fill, { backgroundColor: colors.background }]}>
        {/* Abandon modal (shared) */}
        <Modal
          visible={showAbandonModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowAbandonModal(false)}
        >
          <RNView style={styles.modalOverlay}>
            <RNView style={[styles.modalBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Abandon Game</Text>
              <Text style={[styles.modalMessage, { color: colors.textSecondary }]}>
                Do you really want to abandon the current game? It will not be saved.
              </Text>
              <RNView style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.modalBtn, { borderColor: colors.border, borderWidth: 1 }]}
                  onPress={() => setShowAbandonModal(false)}
                >
                  <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: lossColor }]}
                  onPress={confirmAbandon}
                >
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Yes, abandon</Text>
                </TouchableOpacity>
              </RNView>
            </RNView>
          </RNView>
        </Modal>

        <ScrollView contentContainerStyle={styles.content}>
          {/* Tiebreak header */}
          <RNView style={{ alignItems: 'center', marginBottom: 16 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: lossColor, letterSpacing: 1.2, marginBottom: 4 }}>
              TIEBREAKER
            </Text>
            {tb.players.map((u) => {
              const score = getTiebreakScore(game, u);
              const name = players.find((p) => p.username === u)?.name ?? u;
              return (
                <Text key={u} style={{ fontSize: 15, fontWeight: '600', color: colors.text, marginVertical: 2 }}>
                  {name}: {score}
                </Text>
              );
            })}
          </RNView>
        </ScrollView>

        <RNView style={[styles.bottomArea, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
          <TrumpSelector
            roundNumber={roundNum}
            currentPlayer={getTiebreakTurnPlayer(game, roundNum)}
            onSelect={handleTiebreakTrumpSelected}
            onUndo={tb.rounds.length > 0 ? handleTiebreakUndo : undefined}
          />
        </RNView>
      </RNView>
    );
  }

  if (phase === 'tiebreak_input' && game?.tiebreak && selectedTrump) {
    return (
      <RoundInput
        game={game}
        players={players}
        trump={selectedTrump}
        playerOrder={game.tiebreak.players}
        onSubmit={handleTiebreakSubmitRound}
        onBack={() => {
          setSelectedTrump(null);
          setPhase('tiebreak_trump');
        }}
        tiebreakMode
      />
    );
  }

  if (!game) return null;

  // Trump selection phase
  if (phase === 'trump_select') {
    return (
      <RNView style={[styles.fill, { backgroundColor: colors.background }]}>
        {/* Abandon confirmation modal */}
        <Modal
          visible={showAbandonModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowAbandonModal(false)}
        >
          <RNView style={styles.modalOverlay}>
            <RNView style={[styles.modalBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                Abandon Game
              </Text>
              <Text style={[styles.modalMessage, { color: colors.textSecondary }]}>
                Do you really want to abandon the current game? It will not be saved.
              </Text>
              <RNView style={styles.modalButtons}>
                <TouchableOpacity
                  style={[styles.modalBtn, { borderColor: colors.border, borderWidth: 1 }]}
                  onPress={() => setShowAbandonModal(false)}
                >
                  <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: lossColor }]}
                  onPress={confirmAbandon}
                >
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Yes, abandon</Text>
                </TouchableOpacity>
              </RNView>
            </RNView>
          </RNView>
        </Modal>

        {/* Scrollable top: scoreboard + history */}
        <ScrollView contentContainerStyle={styles.content}>
          <ScoreBoard game={game} playerOrder={playerOrder} />
          {game.rounds.length > 0 && <GameHistory game={game} />}
        </ScrollView>

        {/* Fixed bottom: action buttons + trump selector */}
        <RNView style={[styles.bottomArea, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
          <TrumpSelector
            roundNumber={game.rounds.length + 1}
            currentPlayer={getCurrentTurnPlayer(game, game.rounds.length + 1)}
            dealer={players.find((p) => p.username === getDealer(game, game.rounds.length + 1))?.name ?? getDealer(game, game.rounds.length + 1)}
            onSelect={handleTrumpSelected}
            onUndo={game.rounds.length > 0 ? handleUndo : undefined}
            onMisdeal={handleMisdeal}
          />
        </RNView>
      </RNView>
    );
  }

  // Score input phase
  if (phase === 'score_input' && selectedTrump) {
    return (
      <RoundInput
        game={game}
        players={players}
        trump={selectedTrump}
        playerOrder={playerOrder}
        onSubmit={handleSubmitRound}
        onBack={() => {
          setSelectedTrump(null);
          setPhase('trump_select');
        }}
        onMisdeal={() => handleMisdeal(selectedTrump)}
      />
    );
  }

  return null;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 16, paddingBottom: 8 },
  bottomArea: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: 8,
  },
  actionBtn: {
    borderWidth: 1.5,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  modalBox: {
    width: '100%',
    borderRadius: 16,
    padding: 24,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 10,
    textAlign: 'center',
  },
  modalMessage: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  modalBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
});
