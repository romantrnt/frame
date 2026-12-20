import { Aperture, Bug, Clapperboard, Glasses, Moon, Star, type LucideIcon } from 'lucide-react';
import type { Profile } from '../stores/profile';

export type AvatarOption = {
  id: Profile['avatar'];
  name: string;
  icon: LucideIcon;
};
export const avatarOptions: AvatarOption[] = [
  {
    id: 'orbit',
    name: 'Хлопушка',
    icon: Clapperboard,
  },
  {
    id: 'portal',
    name: 'Объектив',
    icon: Aperture,
  },
  {
    id: 'ladybug',
    name: 'Леди Баг',
    icon: Bug,
  },
  { id: 'star', name: 'Звезда', icon: Star },
  {
    id: 'chemistry',
    name: 'Очки',
    icon: Glasses,
  },
  { id: 'moon', name: 'Луна', icon: Moon },
];
