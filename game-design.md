# Qwen TCG - Design Document

Overview
- Simple turn-based 1v1 trading card game prototype.
- 20-card deck, 5-card starting hand, mana increases by 1 each turn up to 10.
- Card types: Creature (Attack/Health), Spell (one-time effects).
- Keywords: Charge (can attack same turn), Taunt (must be attacked first), Draw.

Turn structure
1. Start of turn: active player gains 1 max mana and refills mana.
2. Draw a card.
3. Play cards from hand by paying mana.
4. Attack with creatures (once per turn) if able.
5. End turn.

Winning
- Reduce opponent's life to 0 (players start at 20 life) or opponent cannot draw from deck when required.

Deliverables in prototype
- WebSocket server for lobby and room handling (1v1).
- Browser client with lobby UI, basic board rendering, and end-turn control.
- Simple card JSON to expand later.

Balance notes
- This is an initial prototype; costs and stats are placeholders. Expect tuning after playtests.
