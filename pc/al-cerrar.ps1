# Lo ejecuta Playnite al cerrar un juego y al cerrarse (ver INSTALAR.md). Solo LEE
# la biblioteca, la deja en un fichero de este PC y lanza el envío a la web, que
# sigue por detrás: Playnite no espera.
$ErrorActionPreference = 'Stop'
$carpeta = Join-Path $env:USERPROFILE '.registro-juegos'
try {
    [void](New-Item -ItemType Directory -Force $carpeta)
    $fecha = { param($d) if ($d) { $d.ToString('yyyy-MM-ddTHH:mm:ss') } else { $null } }
    $lista = foreach ($g in $PlayniteApi.Database.Games) {
        [ordered]@{
            nombre          = $g.Name
            id_playnite     = $g.Id.ToString()
            fuente          = if ($g.Source) { $g.Source.Name } else { $null }
            plataformas     = @($g.Platforms | Where-Object { $_ } | ForEach-Object { $_.Name })
            instalado       = [bool]$g.IsInstalled
            oculto          = [bool]$g.Hidden
            favorito        = [bool]$g.Favorite
            estado          = if ($g.CompletionStatus) { $g.CompletionStatus.Name } else { $null }
            horas_jugadas   = [math]::Round($g.Playtime / 3600, 2)
            veces_jugado    = [int]$g.PlayCount
            ultima_vez      = & $fecha $g.LastActivity
            anadido         = & $fecha $g.Added
            ano_lanzamiento = $g.ReleaseYear
            generos         = @($g.Genres | Where-Object { $_ } | ForEach-Object { $_.Name })
            caratula        = $g.CoverImage
        }
    }
    $json = ConvertTo-Json -InputObject @($lista) -Depth 4 -Compress
    $tmp = Join-Path $carpeta 'biblioteca.tmp'
    [IO.File]::WriteAllText($tmp, $json, (New-Object Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $tmp -Destination (Join-Path $carpeta 'biblioteca.json') -Force
    $proyecto = Split-Path $PSScriptRoot
    Start-Process -WindowStyle Hidden -WorkingDirectory $proyecto -FilePath 'node.exe' -ArgumentList 'scripts/importar.ts', '--al-cerrar'
} catch {
    # Un fallo aqui nunca debe molestar en Playnite
    "$(Get-Date -Format s) $_" | Out-File (Join-Path $carpeta 'al-cerrar-error.log') -Encoding utf8
}
