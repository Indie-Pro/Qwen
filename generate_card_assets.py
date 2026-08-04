#!/usr/bin/env python3
"""
Generate card images and animations for all creatures and spells in the TCG Battle Arena.
Creates static PNG images and animated GIFs for each card.
"""

import os
import math
import json
from PIL import Image, ImageDraw, ImageFont, ImageFilter

# Card database from cards.json
CARDS = [
    # Creatures from cards.json
    {"id": "c1", "name": "Grunt", "type": "creature", "attack": 1, "health": 2, "cost": 1, "text": ""},
    {"id": "c2", "name": "Brawler", "type": "creature", "attack": 3, "health": 2, "cost": 2, "text": "Charge", "charge": True},
    {"id": "c3", "name": "Shieldbearer", "type": "creature", "attack": 1, "health": 4, "cost": 2, "text": "Taunt", "taunt": True},
    {"id": "c4", "name": "Archer", "type": "creature", "attack": 2, "health": 3, "cost": 3, "text": ""},
    {"id": "c5", "name": "Knight", "type": "creature", "attack": 3, "health": 3, "cost": 4, "text": ""},
    {"id": "c6", "name": "Golem", "type": "creature", "attack": 4, "health": 5, "cost": 5, "text": "Taunt", "taunt": True},
    {"id": "c7", "name": "Warchief", "type": "creature", "attack": 5, "health": 4, "cost": 6, "text": ""},
    
    # Spells from cards.json
    {"id": "s1", "name": "Firebolt", "type": "spell", "cost": 1, "text": "Deal 3 damage to a target"},
    {"id": "s2", "name": "Healing Salve", "type": "spell", "cost": 1, "text": "Restore 3 health to your hero"}
]

CARD_WIDTH = 220
CARD_HEIGHT = 300
BORDER_RADIUS = 12

# Type-based colors
TYPE_COLORS = {
    'creature': {
        'primary': (45, 55, 72),       # dark gray-blue
        'secondary': (26, 32, 44),     # darker
        'accent': (251, 191, 36),      # yellow-gold
        'border': (245, 158, 11)       # orange
    },
    'spell': {
        'primary': (59, 130, 246),     # blue
        'secondary': (37, 99, 235),    # darker blue
        'accent': (191, 219, 254),     # light blue
        'border': (96, 165, 250)       # lighter blue
    }
}

# Keyword colors
KEYWORD_COLORS = {
    'charge': (245, 158, 11),    # orange
    'taunt': (16, 185, 129),     # green
    'default': (251, 191, 36)    # gold
}


def get_font(size=24):
    """Get a font, falling back to default if necessary."""
    try:
        return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", size)
    except:
        try:
            return ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", size)
        except:
            return ImageFont.load_default()


def draw_creature_symbol(draw, cx, cy, size, color, card_data):
    """Draw a creature-specific symbol based on keywords."""
    has_charge = card_data.get('charge', False)
    has_taunt = card_data.get('taunt', False)
    
    if has_charge:
        # Draw lightning bolt for charge
        points = [
            (cx + size//4, cy - size//2),
            (cx - size//4, cy),
            (cx + size//6, cy),
            (cx - size//6, cy + size//2),
            (cx + size//3, cy + size//6),
            (cx - size//8, cy + size//6)
        ]
        draw.polygon(points, fill=color)
    elif has_taunt:
        # Draw shield for taunt
        shield_points = [
            (cx, cy - size//2),
            (cx + size//2, cy - size//3),
            (cx + size//2, cy + size//4),
            (cx, cy + size//2),
            (cx - size//2, cy + size//4),
            (cx - size//2, cy - size//3)
        ]
        draw.polygon(shield_points, fill=color)
        # Inner shield detail
        inner_points = [
            (cx, cy - size//4),
            (cx + size//4, cy - size//6),
            (cx + size//4, cy + size//6),
            (cx, cy + size//4),
            (cx - size//4, cy + size//6),
            (cx - size//4, cy - size//6)
        ]
        draw.polygon(inner_points, fill=(*color[:3], 150))
    else:
        # Draw sword for basic creature
        # Blade
        draw.polygon([
            (cx - size//8, cy - size//2),
            (cx + size//8, cy - size//2),
            (cx + size//6, cy + size//3),
            (cx - size//6, cy + size//3)
        ], fill=color)
        # Hilt
        draw.rectangle([cx - size//4, cy + size//3, cx + size//4, cy + size//3 + size//8], fill=color)
        # Handle
        draw.rectangle([cx - size//10, cy + size//3 + size//8, cx + size//10, cy + size//2], fill=color)


def draw_spell_symbol(draw, cx, cy, size, color, card_data):
    """Draw a spell-specific symbol based on effect."""
    name_lower = card_data.get('name', '').lower()
    text_lower = card_data.get('text', '').lower()
    
    if 'damage' in text_lower or 'fire' in name_lower or 'bolt' in name_lower:
        # Fire/explosion symbol
        # Central circle
        draw.ellipse([cx - size//4, cy - size//4, cx + size//4, cy + size//4], fill=color)
        # Rays
        for i in range(8):
            angle = i * math.pi / 4
            rx = cx + int(size//2 * math.cos(angle))
            ry = cy + int(size//2 * math.sin(angle))
            draw.line([(cx, cy), (rx, ry)], fill=color, width=max(2, size//10))
    elif 'heal' in text_lower or 'restore' in text_lower or 'salve' in name_lower:
        # Heart/healing symbol
        left_center = (cx - size//4, cy - size//8)
        right_center = (cx + size//4, cy - size//8)
        
        draw.ellipse([left_center[0] - size//6, left_center[1] - size//6,
                      left_center[0] + size//6, left_center[1] + size//6], fill=color)
        draw.ellipse([right_center[0] - size//6, right_center[1] - size//6,
                      right_center[0] + size//6, right_center[1] + size//6], fill=color)
        
        draw.polygon([
            (cx - size//3, cy - size//8),
            (cx + size//3, cy - size//8),
            (cx, cy + size//3)
        ], fill=color)
    else:
        # Generic magic sparkles
        # Central star
        for i in range(5):
            angle = i * 2 * math.pi / 5 - math.pi / 2
            outer_x = cx + int(size//2 * math.cos(angle))
            outer_y = cy + int(size//2 * math.sin(angle))
            inner_angle = angle + math.pi / 5
            inner_x = cx + int(size//4 * math.cos(inner_angle))
            inner_y = cy + int(size//4 * math.sin(inner_angle))
            
            if i == 0:
                points = [(outer_x, outer_y), (inner_x, inner_y)]
            else:
                points.extend([(inner_x, inner_y)])
                next_outer_angle = (i + 1) * 2 * math.pi / 5 - math.pi / 2
                next_outer_x = cx + int(size//2 * math.cos(next_outer_angle))
                next_outer_y = cy + int(size//2 * math.sin(next_outer_angle))
                points.extend([(next_outer_x, next_outer_y)])
        
        # Draw sparkles around center
        sparkle_positions = [
            (cx + size//3, cy - size//4),
            (cx - size//3, cy + size//4),
            (cx + size//4, cy + size//3),
            (cx - size//4, cy - size//3)
        ]
        for sx, sy in sparkle_positions:
            draw.ellipse([sx - size//10, sy - size//10, sx + size//10, sy + size//10], fill=color)


def create_card_image(card_data, frame=0, total_frames=1):
    """Create a single frame of a card image."""
    card_type = card_data.get('type', 'creature')
    colors = TYPE_COLORS.get(card_type, TYPE_COLORS['creature'])
    
    # Create base card
    card = Image.new('RGBA', (CARD_WIDTH, CARD_HEIGHT), (0, 0, 0, 0))
    draw = ImageDraw.Draw(card)
    
    # Calculate animation offset
    anim_offset = (frame / total_frames) if total_frames > 1 else 0
    
    # Create gradient background
    for y in range(CARD_HEIGHT):
        ratio = y / CARD_HEIGHT
        r = int(colors['primary'][0] * (1 - ratio) + colors['secondary'][0] * ratio)
        g = int(colors['primary'][1] * (1 - ratio) + colors['secondary'][1] * ratio)
        b = int(colors['primary'][2] * (1 - ratio) + colors['secondary'][2] * ratio)
        
        # Add subtle shimmer animation
        shimmer = int(15 * math.sin(ratio * math.pi * 4 + anim_offset * math.pi * 2))
        r = max(0, min(255, r + shimmer))
        g = max(0, min(255, g + shimmer))
        b = max(0, min(255, b + shimmer))
        
        draw.line([(0, y), (CARD_WIDTH, y)], fill=(r, g, b, 255))
    
    # Add rounded corner mask
    mask = Image.new('L', (CARD_WIDTH, CARD_HEIGHT), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.rounded_rectangle([(0, 0), (CARD_WIDTH, CARD_HEIGHT)], radius=BORDER_RADIUS, fill=255)
    card.putalpha(mask)
    
    # Add border glow
    border_width = 3
    for i in range(border_width):
        alpha = int(180 - i * 40)
        rect = [(i, i), (CARD_WIDTH-1-i, CARD_HEIGHT-1-i)]
        draw.rounded_rectangle(rect, radius=BORDER_RADIUS-i, outline=(*colors['border'], alpha), width=1)
    
    # Inner frame
    inner_margin = 12
    draw.rounded_rectangle(
        [(inner_margin, inner_margin), (CARD_WIDTH-inner_margin, CARD_HEIGHT-inner_margin)],
        radius=BORDER_RADIUS-5,
        outline=(*colors['accent'], 80),
        width=1
    )
    
    # Cost circle (top-left)
    cost = card_data.get('cost', 0)
    cost_size = 32
    cost_x = inner_margin + cost_size // 2
    cost_y = inner_margin + cost_size // 2
    draw.ellipse([cost_x - cost_size//2, cost_y - cost_size//2, 
                  cost_x + cost_size//2, cost_y + cost_size//2], 
                 fill=(59, 130, 246, 255))
    
    cost_font = get_font(18)
    cost_bbox = draw.textbbox((0, 0), str(cost), font=cost_font)
    cost_w = cost_bbox[2] - cost_bbox[0]
    draw.text((cost_x - cost_w//2, cost_y - 10), str(cost), font=cost_font, fill=(255, 255, 255, 255))
    
    # Central symbol/art area
    art_size = 100
    art_x = CARD_WIDTH // 2
    art_y = CARD_HEIGHT // 2 - 10 + int(5 * math.sin(anim_offset * math.pi * 2))
    
    if card_type == 'creature':
        draw_creature_symbol(draw, art_x, art_y, art_size, colors['accent'], card_data)
    else:
        draw_spell_symbol(draw, art_x, art_y, art_size, colors['accent'], card_data)
    
    # Add glow effect around symbol
    symbol_glow = Image.new('RGBA', (CARD_WIDTH, CARD_HEIGHT), (0, 0, 0, 0))
    symbol_glow_draw = ImageDraw.Draw(symbol_glow)
    glow_size = art_size + 20
    glow_alpha = int(60 + 30 * math.sin(anim_offset * math.pi * 2))
    if card_type == 'creature':
        symbol_glow_draw.ellipse([
            art_x - glow_size//2, art_y - glow_size//2,
            art_x + glow_size//2, art_y + glow_size//2
        ], fill=(*colors['accent'], glow_alpha))
    symbol_glow = symbol_glow.filter(ImageFilter.GaussianBlur(radius=15))
    card = Image.alpha_composite(card, symbol_glow)
    draw = ImageDraw.Draw(card)
    
    # Get fonts
    title_font = get_font(20)
    type_font = get_font(14)
    text_font = get_font(13)
    stats_font = get_font(18)
    
    # Card name
    name = card_data.get('name', 'Unknown')
    name_bbox = draw.textbbox((0, 0), name, font=title_font)
    name_width = name_bbox[2] - name_bbox[0]
    name_x = (CARD_WIDTH - name_width) // 2
    name_y = inner_margin + 5
    draw.text((name_x, name_y), name, font=title_font, fill=colors['accent'])
    
    # Card type
    card_type_text = card_type.capitalize()
    type_bbox = draw.textbbox((0, 0), card_type_text, font=type_font)
    type_width = type_bbox[2] - type_bbox[0]
    type_x = (CARD_WIDTH - type_width) // 2
    type_y = name_y + 22
    draw.text((type_x, type_y), card_type_text, font=type_font, fill=(150, 150, 150, 200))
    
    # Card text/description
    text = card_data.get('text', '')
    if text:
        # Wrap text if needed
        max_chars = 25
        words = text.split()
        lines = []
        current_line = []
        
        for word in words:
            current_line.append(word)
            if len(' '.join(current_line)) > max_chars:
                lines.append(' '.join(current_line[:-1]))
                current_line = [current_line[-1]]
        if current_line:
            lines.append(' '.join(current_line))
        
        text_y = CARD_HEIGHT - 60
        for line in lines[:2]:  # Max 2 lines
            line_bbox = draw.textbbox((0, 0), line, font=text_font)
            line_width = line_bbox[2] - line_bbox[0]
            line_x = (CARD_WIDTH - line_width) // 2
            draw.text((line_x, text_y), line, font=text_font, fill=(200, 200, 200, 220))
            text_y += 16
    
    # Stats for creatures (bottom corners)
    if card_type == 'creature':
        attack = card_data.get('attack', 0)
        health = card_data.get('health', 0)
        
        # Attack (bottom-left) - sword icon
        attack_bg_x = inner_margin + 20
        attack_bg_y = CARD_HEIGHT - inner_margin - 16
        draw.ellipse([attack_bg_x - 14, attack_bg_y - 14, attack_bg_x + 14, attack_bg_y + 14], 
                     fill=(249, 115, 22, 255))
        attack_bbox = draw.textbbox((0, 0), str(attack), font=stats_font)
        attack_w = attack_bbox[2] - attack_bbox[0]
        draw.text((attack_bg_x - attack_w//2, attack_bg_y - 10), str(attack), 
                  font=stats_font, fill=(255, 255, 255, 255))
        
        # Health (bottom-right) - heart icon
        health_bg_x = CARD_WIDTH - inner_margin - 20
        health_bg_y = CARD_HEIGHT - inner_margin - 16
        draw.ellipse([health_bg_x - 14, health_bg_y - 14, health_bg_x + 14, health_bg_y + 14], 
                     fill=(239, 68, 68, 255))
        health_bbox = draw.textbbox((0, 0), str(health), font=stats_font)
        health_w = health_bbox[2] - health_bbox[0]
        draw.text((health_bg_x - health_w//2, health_bg_y - 10), str(health), 
                  font=stats_font, fill=(255, 255, 255, 255))
        
        # Keyword badges
        badge_y = inner_margin + 40
        badge_x_offset = 0
        
        if card_data.get('charge', False):
            badge_x = CARD_WIDTH // 2 - 35
            draw.rounded_rectangle([(badge_x, badge_y), (badge_x + 70, badge_y + 20)], 
                                   radius=10, fill=(*KEYWORD_COLORS['charge'], 200))
            badge_text = "CHARGE"
            badge_font = get_font(12)
            badge_bbox = draw.textbbox((0, 0), badge_text, font=badge_font)
            badge_w = badge_bbox[2] - badge_bbox[0]
            draw.text((CARD_WIDTH // 2 - badge_w//2, badge_y + 3), badge_text, 
                      font=badge_font, fill=(255, 255, 255, 255))
        
        if card_data.get('taunt', False):
            badge_y = inner_margin + 65 if card_data.get('charge', False) else badge_y
            draw.rounded_rectangle([(CARD_WIDTH // 2 - 30, badge_y), (CARD_WIDTH // 2 + 30, badge_y + 20)], 
                                   radius=10, fill=(*KEYWORD_COLORS['taunt'], 200))
            badge_text = "TAUNT"
            badge_font = get_font(12)
            badge_bbox = draw.textbbox((0, 0), badge_text, font=badge_font)
            badge_w = badge_bbox[2] - badge_bbox[0]
            draw.text((CARD_WIDTH // 2 - badge_w//2, badge_y + 3), badge_text, 
                      font=badge_font, fill=(255, 255, 255, 255))
    
    return card


def generate_card_assets(output_dir='assets/cards'):
    """Generate all card assets."""
    os.makedirs(output_dir, exist_ok=True)
    
    frames_per_animation = 12
    
    for card in CARDS:
        card_id = card['id']
        card_name = card['name'].lower().replace(' ', '_')
        card_type = card.get('type', 'creature')
        
        print(f"Generating assets for {card['name']} ({card_id})...")
        
        # Generate static card image
        static_card = create_card_image(card)
        static_path = os.path.join(output_dir, f'{card_id}_{card_name}.png')
        static_card.save(static_path, 'PNG')
        print(f"  Created: {static_path}")
        
        # Generate animated card
        frames = []
        for frame in range(frames_per_animation):
            card_frame = create_card_image(card, frame=frame, total_frames=frames_per_animation)
            frames.append(card_frame)
        
        # Save as GIF
        gif_path = os.path.join(output_dir, f'{card_id}_{card_name}_animated.gif')
        frames[0].save(
            gif_path,
            save_all=True,
            append_images=frames[1:],
            duration=120,
            loop=0,
            optimize=True
        )
        print(f"  Created: {gif_path}")
        
        print()
    
    print("All card assets generated successfully!")
    print(f"\nOutput directory: {output_dir}")
    print("\nGenerated files:")
    for card in CARDS:
        card_id = card['id']
        card_name = card['name'].lower().replace(' ', '_')
        print(f"  - {card_id}_{card_name}.png (static)")
        print(f"  - {card_id}_{card_name}_animated.gif (animated)")


if __name__ == '__main__':
    generate_card_assets()
