$ErrorActionPreference = 'Stop'

$appId = '1:141132468573:android:78ddb455cc67de20f458b4'
$appRoot = "https://firebaseappcheck.googleapis.com/v1/projects/141132468573/apps/$appId"
$apiBase = 'https://trainwatchapi.cloud.run'
$envPath = Join-Path $PSScriptRoot '../mobile/.env'
$apiKey = ((Get-Content -LiteralPath $envPath | Where-Object {
    $_ -match '^EXPO_PUBLIC_FIREBASE_API_KEY='
}) -split '=', 2)[1]
if (-not $apiKey) { throw 'Local Firebase API key is missing' }

$googleToken = gcloud auth print-access-token
$adminHeaders = @{
    Authorization = "Bearer $googleToken"
    'x-goog-user-project' = 'trainwatch'
}
$debugSecret = [guid]::NewGuid().ToString()
$debugName = $null
$userToken = $null
$appToken = $null
$watchId = $null
$deviceId = 'staging-smoke-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$journeyDate = (Get-Date).AddDays(10).ToString('yyyy-MM-dd')

try {
    $created = Invoke-RestMethod -Method Post -Uri "$appRoot/debugTokens" `
        -Headers $adminHeaders -ContentType 'application/json' `
        -Body (@{
            displayName = 'Temporary staging full API smoke'
            token = $debugSecret
        } | ConvertTo-Json)
    $debugName = $created.name
    $appToken = (Invoke-RestMethod -Method Post `
        -Uri "$($appRoot):exchangeDebugToken?key=$apiKey" `
        -ContentType 'application/json' `
        -Body (@{ debugToken = $debugSecret } | ConvertTo-Json)).token
    $signedIn = Invoke-RestMethod -Method Post `
        -Uri "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=$apiKey" `
        -ContentType 'application/json' -Body '{"returnSecureToken":true}'
    $userToken = $signedIn.idToken
    $headers = @{
        Authorization = "Bearer $userToken"
        'X-Firebase-AppCheck' = $appToken
    }

    $response = Invoke-WebRequest -Uri "$apiBase/api/v1/watches" `
        -Headers $headers -SkipHttpErrorCheck
    Write-Output "watches_list=$($response.StatusCode)"

    $watchBody = @{
        train_number = '12623'
        source = 'MAS'
        destination = 'TVC'
        journey_date = $journeyDate
        travel_class = 'SL'
        quota = 'GN'
        condition = @{ kind = 'seats_below'; maximum_position = 2 }
    } | ConvertTo-Json -Depth 5
    $response = Invoke-WebRequest -Uri "$apiBase/api/v1/watches" -Method Post `
        -Headers $headers -ContentType 'application/json' -Body $watchBody `
        -SkipHttpErrorCheck
    Write-Output "watch_create=$($response.StatusCode)"
    if ($response.StatusCode -eq 201) {
        $watchId = ($response.Content | ConvertFrom-Json).watch_id
    } else {
        Write-Output "watch_create_response=$($response.Content)"
    }

    $response = Invoke-WebRequest -Uri "$apiBase/api/v1/devices/$deviceId" `
        -Method Put -Headers $headers -ContentType 'application/json' `
        -Body '{"fcm_token":"staging-smoke-placeholder","platform":"android"}' `
        -SkipHttpErrorCheck
    Write-Output "device_register=$($response.StatusCode)"

    $routeBody = @{
        train_no = '12623'
        origin = 'MAS'
        destination = 'TVC'
        journey_date = $journeyDate
        travel_class = 'SL'
        quota = 'GN'
    } | ConvertTo-Json
    $response = Invoke-WebRequest -Uri "$apiBase/api/v1/trains/smart-routes" `
        -Method Post -Headers $headers -ContentType 'application/json' `
        -Body $routeBody -SkipHttpErrorCheck -TimeoutSec 60
    Write-Output "smart_route_query=$($response.StatusCode)"
    if ($response.StatusCode -ne 200) {
        Write-Output "smart_route_response=$($response.Content)"
    }
}
finally {
    if ($userToken -and $appToken) {
        $headers = @{
            Authorization = "Bearer $userToken"
            'X-Firebase-AppCheck' = $appToken
        }
        if ($watchId) {
            try {
                $response = Invoke-WebRequest -Uri "$apiBase/api/v1/watches/$watchId" `
                    -Method Delete -Headers $headers -SkipHttpErrorCheck
                Write-Output "watch_cleanup=$($response.StatusCode)"
            }
            catch { Write-Output 'watch_cleanup=failed' }
        }
        try {
            $response = Invoke-WebRequest -Uri "$apiBase/api/v1/devices/$deviceId" `
                -Method Delete -Headers $headers -SkipHttpErrorCheck
            Write-Output "device_cleanup=$($response.StatusCode)"
        }
        catch { Write-Output 'device_cleanup=failed' }
    }
    if ($userToken) {
        try {
            Invoke-RestMethod -Method Post `
                -Uri "https://identitytoolkit.googleapis.com/v1/accounts:delete?key=$apiKey" `
                -ContentType 'application/json' `
                -Body (@{ idToken = $userToken } | ConvertTo-Json) | Out-Null
            Write-Output 'temporary_user_deleted=yes'
        }
        catch { Write-Output 'temporary_user_deleted=no' }
    }
    if ($debugName) {
        try {
            Invoke-RestMethod -Method Delete `
                -Uri "https://firebaseappcheck.googleapis.com/v1/$debugName" `
                -Headers $adminHeaders | Out-Null
            Write-Output 'debug_token_deleted=yes'
        }
        catch { Write-Output 'debug_token_deleted=no' }
    }
}
