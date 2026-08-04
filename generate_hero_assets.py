#!/usr/bin/env python3
"""
Generate hero card images and animations for the TCG Battle Arena.
Creates static PNG images and animated GIFs for each hero class.
"""

import os
import math
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance
import imageio.v2 as imageio

# Hero classes with their properties
HEROES = {
    'mage': {
        'name': 'Mage',
        'power_name': 'Fireblast',
        'power_desc': 'Deal 3 damage to the enemy hero',
        'emoji': '🔥',
        'primary_color': (249, 115, 22),      # orange
        'secondary_color': (147, 51, 234),    # purple
        'accent_color': (251, 191, 36),       # yellow
        'symbol': 'fire'
    },
    'priest': {
        'name': 'Priest',
        'power_name': 'Restoration',
        'power_desc': 'Restore 3 health to your hero',
        'emoji': '💚',
        'primary_color': (74, 222, 128),      # green
        'secondary_color': (34, 197, 94),     # darker green
        'accent_color': (255, 255, 255),      # white
        'symbol': 'heart'
    },
    'scholar': {
        'name': 'Scholar',
        'power_name': 'Insight',
        'power_desc': 'Draw a card',
        'emoji': '📖',
        'primary_color': (96, 165, 250),      # blue
        'secondary_color': (59, 130, 246),    # darker blue
        'accent_color': (191, 219, 254),      # light blue
        'symbol': 'book'
    }
}

CARD_WIDTH = 400
CARD_HEIGHT = 560
BORDER_RADIUS = 20


def get_font(size=24):
    """Get a font, falling back to default if necessary."""
    try:
        return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", size)
    except:
        try:
            return ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", size)
        except:
            return ImageFont.load_default()


def draw_fire_symbol(draw, cx, cy, size, color):
    """Draw a fire/flame symbol."""
    # Draw multiple flame shapes
    for i in range(3):
        offset = i * 8
        points = [
            (cx, cy - size + offset),
            (cx + size//2 - offset, cy - size//4),
            (cx + size//3, cy + size//2),
            (cx - size//3, cy + size//2),
            (cx - size//2 + offset, cy - size//4)
        ]
        draw.polygon(points, fill=color)


def draw_heart_symbol(draw, cx, cy, size, color):
    """Draw a heart symbol."""
    # Draw heart shape using circles and polygon
    left_center = (cx - size//3, cy - size//6)
    right_center = (cx + size//3, cy - size//6)
    
    # Draw two circles for top of heart
    draw.ellipse([left_center[0] - size//3, left_center[1] - size//3,
                  left_center[0] + size//3, left_center[1] + size//3], fill=color)
    draw.ellipse([right_center[0] - size//3, right_center[1] - size//3,
                  right_center[0] + size//3, right_center[1] + size//3], fill=color)
    
    # Draw triangle for bottom of heart
    points = [
        (cx - size//2, cy - size//6),
        (cx + size//2, cy - size//6),
        (cx, cy + size//2)
    ]
    draw.polygon(points, fill=color)


def draw_book_symbol(draw, cx, cy, size, color):
    """Draw a book symbol."""
    # Draw open book
    book_width = size
    book_height = size // 2
    
    # Left page
    left_points = [
        (cx - book_width//2, cy - book_height//2),
        (cx, cy - book_height//3),
        (cx, cy + book_height//2),
        (cx - book_width//2, cy + book_height//2)
    ]
    draw.polygon(left_points, fill=color)
    
    # Right page
    right_points = [
        (cx + book_width//2, cy - book_height//2),
        (cx, cy - book_height//3),
        (cx, cy + book_height//2),
        (cx + book_width//2, cy + book_height//2)
    ]
    draw.polygon(right_points, fill=color)
    
    # Book spine
    draw.line([(cx, cy - book_height//3), (cx, cy + book_height//2)], 
              fill=color, width=3)


def draw_symbol(draw, symbol_type, cx, cy, size, color):
    """Draw the appropriate symbol based on type."""
    if symbol_type == 'fire':
        draw_fire_symbol(draw, cx, cy, size, color)
    elif symbol_type == 'heart':
        draw_heart_symbol(draw, cx, cy, size, color)
    elif symbol_type == 'book':
        draw_book_symbol(draw, cx, cy, size, color)


def create_hero_card(hero_key, hero_data, frame=0, total_frames=1):
    """Create a single frame of a hero card."""
    # Create base card
    card = Image.new('RGBA', (CARD_WIDTH, CARD_HEIGHT), (0, 0, 0, 0))
    draw = ImageDraw.Draw(card)
    
    # Calculate gradient colors with animation offset
    anim_offset = (frame / total_frames) * 0.3 if total_frames > 1 else 0
    
    # Create gradient background
    for y in range(CARD_HEIGHT):
        ratio = y / CARD_HEIGHT
        r = int(hero_data['primary_color'][0] * (1 - ratio) + hero_data['secondary_color'][0] * ratio)
        g = int(hero_data['primary_color'][1] * (1 - ratio) + hero_data['secondary_color'][1] * ratio)
        b = int(hero_data['primary_color'][2] * (1 - ratio) + hero_data['secondary_color'][2] * ratio)
        
        # Add subtle animation shimmer
        shimmer = int(20 * math.sin(ratio * math.pi * 4 + anim_offset * math.pi * 2))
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
    border_width = 4
    for i in range(border_width):
        alpha = int(200 - i * 40)
        rect = [(i, i), (CARD_WIDTH-1-i, CARD_HEIGHT-1-i)]
        draw.rounded_rectangle(rect, radius=BORDER_RADIUS-i, outline=(*hero_data['accent_color'], alpha), width=1)
    
    # Inner frame
    inner_margin = 20
    draw.rounded_rectangle(
        [(inner_margin, inner_margin), (CARD_WIDTH-inner_margin, CARD_HEIGHT-inner_margin)],
        radius=BORDER_RADIUS-5,
        outline=(*hero_data['accent_color'], 100),
        width=2
    )
    
    # Draw central symbol (larger, animated)
    symbol_size = 120 + int(20 * math.sin(anim_offset * math.pi * 2))
    symbol_y = CARD_HEIGHT // 2 - 20 + int(10 * math.cos(anim_offset * math.pi * 2))
    draw_symbol(draw, hero_data['symbol'], CARD_WIDTH//2, symbol_y, symbol_size, hero_data['accent_color'])
    
    # Add glow effect around symbol
    symbol_glow = Image.new('RGBA', (CARD_WIDTH, CARD_HEIGHT), (0, 0, 0, 0))
    symbol_glow_draw = ImageDraw.Draw(symbol_glow)
    glow_size = symbol_size + 30
    glow_alpha = int(80 + 40 * math.sin(anim_offset * math.pi * 2))
    symbol_glow_draw.ellipse([
        CARD_WIDTH//2 - glow_size//2,
        symbol_y - glow_size//2,
        CARD_WIDTH//2 + glow_size//2,
        symbol_y + glow_size//2
    ], fill=(*hero_data['accent_color'], glow_alpha))
    symbol_glow = symbol_glow.filter(ImageFilter.GaussianBlur(radius=20))
    card = Image.alpha_composite(card, symbol_glow)
    draw = ImageDraw.Draw(card)
    
    # Get fonts
    title_font = get_font(36)
    power_font = get_font(28)
    desc_font = get_font(20)
    small_font = get_font(18)
    
    # Hero name at top
    title_text = hero_data['name']
    title_bbox = draw.textbbox((0, 0), title_text, font=title_font)
    title_width = title_bbox[2] - title_bbox[0]
    title_x = (CARD_WIDTH - title_width) // 2
    title_y = 30
    draw.text((title_x, title_y), title_text, font=title_font, fill=(255, 255, 255, 255))
    
    # Power cost indicator
    cost_bg_x = CARD_WIDTH // 2 - 25
    cost_bg_y = 75
    draw.ellipse([(cost_bg_x, cost_bg_y), (cost_bg_x + 50, cost_bg_y + 50)], 
                 fill=(59, 130, 246, 255))
    draw.text((cost_bg_x + 25, cost_bg_y + 12), "2", font=small_font, fill=(255, 255, 255, 255))
    
    # Power name
    power_text = hero_data['power_name']
    power_bbox = draw.textbbox((0, 0), power_text, font=power_font)
    power_width = power_bbox[2] - power_bbox[0]
    power_x = (CARD_WIDTH - power_width) // 2
    power_y = 140
    draw.text((power_x, power_y), power_text, font=power_font, fill=hero_data['accent_color'])
    
    # Power description
    desc_text = hero_data['power_desc']
    desc_bbox = draw.textbbox((0, 0), desc_text, font=desc_font)
    desc_width = desc_bbox[2] - desc_bbox[0]
    desc_x = (CARD_WIDTH - desc_width) // 2
    desc_y = CARD_HEIGHT - 80
    draw.text((desc_x, desc_y), desc_text, font=desc_font, fill=(200, 200, 200, 200))
    
    # Card type
    type_text = "Hero"
    type_bbox = draw.textbbox((0, 0), type_text, font=small_font)
    type_width = type_bbox[2] - type_bbox[0]
    type_x = (CARD_WIDTH - type_width) // 2
    type_y = CARD_HEIGHT - 45
    draw.text((type_x, type_y), type_text, font=small_font, fill=(150, 150, 150, 180))
    
    # Add decorative corners
    corner_size = 30
    corner_color = (*hero_data['accent_color'], 180)
    
    # Top-left corner
    draw.arc([(-corner_size, -corner_size), (corner_size, corner_size)], 
             90, 180, fill=corner_color, width=3)
    # Top-right corner
    draw.arc([(CARD_WIDTH-corner_size, -corner_size), (CARD_WIDTH+corner_size, corner_size)], 
             0, 90, fill=corner_color, width=3)
    # Bottom-left corner
    draw.arc([(-corner_size, CARD_HEIGHT-corner_size), (corner_size, CARD_HEIGHT+corner_size)], 
             180, 270, fill=corner_color, width=3)
    # Bottom-right corner
    draw.arc([(CARD_WIDTH-corner_size, CARD_HEIGHT-corner_size), (CARD_WIDTH+corner_size, CARD_HEIGHT+corner_size)], 
             270, 360, fill=corner_color, width=3)
    
    return card


def generate_hero_assets(output_dir='assets/heroes'):
    """Generate all hero card assets."""
    os.makedirs(output_dir, exist_ok=True)
    
    frames_per_animation = 16
    
    for hero_key, hero_data in HEROES.items():
        print(f"Generating assets for {hero_data['name']}...")
        
        # Generate static card image
        static_card = create_hero_card(hero_key, hero_data)
        static_path = os.path.join(output_dir, f'{hero_key}_card.png')
        static_card.save(static_path, 'PNG')
        print(f"  Created: {static_path}")
        
        # Generate animated card
        frames = []
        for frame in range(frames_per_animation):
            card_frame = create_hero_card(hero_key, hero_data, frame=frame, total_frames=frames_per_animation)
            frames.append(card_frame)
        
        # Save as GIF
        gif_path = os.path.join(output_dir, f'{hero_key}_animated.gif')
        frames[0].save(
            gif_path,
            save_all=True,
            append_images=frames[1:],
            duration=100,
            loop=0,
            optimize=True
        )
        print(f"  Created: {gif_path}")
        
        # Generate avatar icon (smaller version)
        avatar_size = 100
        avatar = Image.new('RGBA', (avatar_size, avatar_size), (0, 0, 0, 0))
        avatar_draw = ImageDraw.Draw(avatar)
        
        # Circular background with gradient
        for y in range(avatar_size):
            for x in range(avatar_size):
                dist = math.sqrt((x - avatar_size//2)**2 + (y - avatar_size//2)**2)
                if dist < avatar_size//2:
                    ratio = dist / (avatar_size//2)
                    r = int(hero_data['primary_color'][0] * (1 - ratio) + hero_data['secondary_color'][0] * ratio)
                    g = int(hero_data['primary_color'][1] * (1 - ratio) + hero_data['secondary_color'][1] * ratio)
                    b = int(hero_data['primary_color'][2] * (1 - ratio) + hero_data['secondary_color'][2] * ratio)
                    avatar.putpixel((x, y), (r, g, b, 255))
        
        # Draw smaller symbol in center
        draw_symbol(avatar_draw, hero_data['symbol'], avatar_size//2, avatar_size//2, 40, hero_data['accent_color'])
        
        avatar_path = os.path.join(output_dir, f'{hero_key}_avatar.png')
        avatar.save(avatar_path, 'PNG')
        print(f"  Created: {avatar_path}")
        
        # Generate animated avatar
        avatar_frames = []
        for frame in range(frames_per_animation):
            avatar_frame = Image.new('RGBA', (avatar_size, avatar_size), (0, 0, 0, 0))
            avatar_draw = ImageDraw.Draw(avatar_frame)
            
            # Animated gradient background
            anim_offset = (frame / frames_per_animation)
            for y in range(avatar_size):
                for x in range(avatar_size):
                    dist = math.sqrt((x - avatar_size//2)**2 + (y - avatar_size//2)**2)
                    if dist < avatar_size//2:
                        ratio = dist / (avatar_size//2)
                        r = int(hero_data['primary_color'][0] * (1 - ratio) + hero_data['secondary_color'][0] * ratio)
                        g = int(hero_data['primary_color'][1] * (1 - ratio) + hero_data['secondary_color'][1] * ratio)
                        b = int(hero_data['primary_color'][2] * (1 - ratio) + hero_data['secondary_color'][2] * ratio)
                        
                        # Add pulse effect
                        pulse = int(30 * math.sin(ratio * math.pi * 3 + anim_offset * math.pi * 2))
                        r = max(0, min(255, r + pulse))
                        g = max(0, min(255, g + pulse))
                        b = max(0, min(255, b + pulse))
                        
                        avatar_frame.putpixel((x, y), (r, g, b, 255))
            
            # Draw symbol with slight animation
            symbol_pulse = int(5 * math.sin(anim_offset * math.pi * 2))
            draw_symbol(avatar_draw, hero_data['symbol'], avatar_size//2, avatar_size//2, 40 + symbol_pulse, hero_data['accent_color'])
            
            avatar_frames.append(avatar_frame)
        
        avatar_gif_path = os.path.join(output_dir, f'{hero_key}_avatar_animated.gif')
        avatar_frames[0].save(
            avatar_gif_path,
            save_all=True,
            append_images=avatar_frames[1:],
            duration=100,
            loop=0,
            optimize=True
        )
        print(f"  Created: {avatar_gif_path}")
        
        print()
    
    print("All hero assets generated successfully!")
    print(f"\nOutput directory: {output_dir}")
    print("\nGenerated files:")
    for hero_key in HEROES.keys():
        print(f"  - {hero_key}_card.png (static card)")
        print(f"  - {hero_key}_animated.gif (animated card)")
        print(f"  - {hero_key}_avatar.png (static avatar)")
        print(f"  - {hero_key}_avatar_animated.gif (animated avatar)")


if __name__ == '__main__':
    generate_hero_assets()
