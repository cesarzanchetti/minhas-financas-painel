#!/bin/bash
# copia o app web para o site do painel
mkdir -p /home/claude/painel/site && find /home/claude/painel/site -mindepth 1 -maxdepth 1 ! -name planner -exec rm -rf {} + && cp -r /home/claude/app/www/* /home/claude/painel/site/ && touch /home/claude/painel/site/.nojekyll
