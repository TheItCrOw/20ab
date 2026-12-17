import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View as RNView, Platform } from 'react-native';
import { Text } from './Themed';
import Colors, { accent, loss } from '@/constants/Colors';
import { useColorScheme } from './useColorScheme';
import { TrumpSuit, TRUMP_LABELS, TRUMP_ALIASES, TRUMP_SYMBOLS, TRUMP_COLORS } from '@/models/types';

const SUITS: TrumpSuit[] = ['hearts', 'clubs', 'diamonds', 'spades'];

interface Props {
  onSelect: (suit: TrumpSuit) => void;
  roundNumber: number;
  currentPlayer?: string;
  dealer?: string;
  onUndo?: () => void;
  onMisdeal?: (suit: TrumpSuit) => void;
}

export default function TrumpSelector({ onSelect, roundNumber, currentPlayer, dealer, onUndo, onMisdeal }: Props) {
  const colorScheme = useColorScheme() ?? 'dark';
  const colors = Colors[colorScheme];
  const accentColor = colorScheme === 'dark' ? accent.dark : accent.light;
  const lossColor = colorScheme === 'dark' ? loss.dark : loss.light;
  const [misdealMode, setMisdealMode] = useState(false);

  return (
    <RNView style={[styles.container, { backgroundColor: 'transparent' }]}>
      <RNView style={styles.headerRow}>
        <RNView style={styles.headerText}>
          <Text style={[styles.roundLabel, { color: misdealMode ? lossColor : colors.textSecondary }]}>
            {misdealMode ? 'VERGEBEN' : `ROUND ${roundNumber}`}
          </Text>
          {misdealMode && dealer ? (
            <Text style={[styles.currentPlayer, { color: lossColor }]}>
              {dealer} gets +5 penalty
            </Text>
          ) : currentPlayer ? (
            <Text style={[styles.currentPlayer, { color: accentColor }]}>
              {currentPlayer}'s turn
            </Text>
          ) : null}
        </RNView>
        <RNView style={{ flexDirection: 'row', gap: 8 }}>
          {onMisdeal && (
            <TouchableOpacity
              style={[styles.undoBtn, { borderColor: misdealMode ? lossColor : colors.textTertiary, backgroundColor: misdealMode ? lossColor + '18' : 'transparent' }]}
              onPress={() => setMisdealMode(!misdealMode)}
              activeOpacity={0.7}
            >
              <Text style={{ color: misdealMode ? lossColor : colors.textTertiary, fontWeight: '600', fontSize: 13 }}>Vergeben</Text>
            </TouchableOpacity>
          )}
          {onUndo && (
            <TouchableOpacity
              style={[styles.undoBtn, { borderColor: accentColor }]}
              onPress={onUndo}
              activeOpacity={0.7}
            >
              <Text style={{ color: accentColor, fontWeight: '600', fontSize: 13 }}>Undo</Text>
            </TouchableOpacity>
          )}
        </RNView>
      </RNView>

      {misdealMode && (
        <Text style={{ color: colors.textSecondary, fontSize: 12, textAlign: 'center', marginBottom: 8 }}>
          Select the trump that was dealt
        </Text>
      )}

      <RNView style={styles.grid}>
        {SUITS.map((suit) => (
          <TouchableOpacity
            key={suit}
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: misdealMode ? lossColor + '40' : colors.border },
            ]}
            onPress={() => {
              if (misdealMode && onMisdeal) {
                setMisdealMode(false);
                onMisdeal(suit);
              } else {
                onSelect(suit);
              }
            }}
            activeOpacity={0.75}
          >
            <Text style={[styles.symbol, { color: TRUMP_COLORS[suit] }]}>
              {TRUMP_SYMBOLS[suit]}
            </Text>
            <Text style={[styles.label, { color: colors.text }]}>
              {TRUMP_LABELS[suit]}
            </Text>
            <Text style={[styles.alias, { color: colors.textSecondary }]}>
              aka {TRUMP_ALIASES[suit]}
            </Text>
            {suit === 'hearts' && (
              <RNView style={[styles.badge, { backgroundColor: `${TRUMP_COLORS.hearts}18` }]}>
                <Text style={[styles.badgeText, { color: TRUMP_COLORS.hearts }]}>×2 points</Text>
              </RNView>
            )}
            {suit === 'clubs' && (
              <RNView style={[styles.badge, { backgroundColor: `${accentColor}14` }]}>
                <Text style={[styles.badgeText, { color: accentColor }]}>all must play</Text>
              </RNView>
            )}
          </TouchableOpacity>
        ))}
      </RNView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 16, paddingVertical: 12 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  headerText: {
    flex: 1,
  },
  undoBtn: {
    borderWidth: 1.5,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 14,
    marginLeft: 12,
  },
  roundLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 2,
  },
  currentPlayer: {
    fontSize: 16,
    fontWeight: '800',
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.4,
    textAlign: 'center',
    marginBottom: 14,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
  },
  card: {
    width: '45%',
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 10,
    gap: 4,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 4,
      },
      android: { elevation: 1 },
    }),
  },
  symbol: { fontSize: 34, lineHeight: 40 },
  label: { fontSize: 15, fontWeight: '700' },
  alias: { fontSize: 11, fontStyle: 'italic', marginTop: -2 },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
    marginTop: 2,
  },
  badgeText: { fontSize: 10, fontWeight: '700' },
});
